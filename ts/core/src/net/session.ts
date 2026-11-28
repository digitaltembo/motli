import { withClock } from "../clock";
import { Random, seededRandom, withRandom } from "../random";
import { addMessages, handledEvent, runCommand } from "../rules/utils";
import { TypedEventTarget } from "../TypedEventTarget";
import { Label, State } from "../types";
import { Channel } from "./channel";
import {
  ClientMessage,
  parseServerMessage,
  PeerInfo,
  ServerMessage,
} from "./protocol";
import { t } from "../text";

/** Creates the game from the players' names in turn order */
export type CreateGame = (players: string[]) => State;

/**
 * Prepares to create the game from the relay's settings (e.g. loading its dictionary). The
 * game itself must be created synchronously, drawing all its randomness from `random`, so
 * that every surface creates the same game
 */
export type GameFactory = (config: unknown) => CreateGame | Promise<CreateGame>;

export type PlayEvent = {
  /** Index of the player who made the play */
  player: number;
  input: string;
  /** Whether this surface made the play */
  mine: boolean;
};

type SessionEventMap = {
  /** Players who have joined so far */
  lobby: { players: PeerInfo[]; expected: number };
  start: State;
  /** A play was applied (by anyone), changing `state` */
  play: PlayEvent;
  /** Someone disconnected, which ends the game */
  left: { name: string };
  error: string;
  /** The connection to the relay closed */
  closed: null;
  /** A chat message, from this surface's player or another (`to` is set if it was private) */
  chat: ChatEvent;
  /** Input that isn't a game command (e.g. /help), for the surface to handle */
  unhandledCommand: [string, string[]];
  /** Input was handled locally (rejected, or answered with choices) and not sent */
  local: State;
};

export type ChatEvent = {
  /** Name of the player who sent it */
  from: string;
  text: string;
  /** Name of the one player it was sent to, if it wasn't sent to everyone */
  to?: string;
  /** Whether this surface's player sent it */
  mine: boolean;
};

/**
 * Parses "/message <text>", "/m <text>" or "/m:<name> <text>" (to just that player), or
 * returns undefined if the line isn't a chat command
 */
export function parseChat(
  line: string,
): { text: string; to?: string } | undefined {
  const match = /^\/(?:m|message)(?::(\S*))?(?:\s+([\s\S]*))?$/.exec(
    line.trim(),
  );
  if (match == null) {
    return undefined;
  }
  const [, to, text = ""] = match;
  return to == null ? { text: text.trim() } : { text: text.trim(), to };
}

/** Compares names ignoring case and spaces, so "/m:bobby" reaches "Bobby (2)"'s prefix */
const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, "");

/** Splits a line into a command and its arguments, as the Repl does */
export function parseInput(line: string): [string, string[]] {
  const args = line.trim().split(/\s+/);
  return args[0].startsWith("/")
    ? [args[0].substring(1), args.slice(1)]
    : ["enter", args];
}

/**
 * One player's view of a game played over a channel. Every surface runs its own copy of the
 * game, seeded the same, and applies every play the relay broadcasts, in order. Input is
 * checked locally first, so invalid plays and plays needing a choice (e.g. where to place a
 * word) never leave this surface; only plays that will succeed are sent.
 *
 * A session can also watch instead of play (`watch`), e.g. to show the board on a shared
 * screen while the players play from their own: it follows the game like any other, with
 * `me` at -1 (so it sees only what's public), but can't play or chat
 */
export class NetSession extends TypedEventTarget<SessionEventMap> {
  /** The game, once started. Before then, undefined */
  state?: State;
  /** Index of this surface's player in the game's players, once started */
  me = -1;
  players: PeerInfo[] = [];
  /** How many players the game is waiting for */
  expected = 0;
  private id = -1;
  private seq = 0;
  /** Which round of the game this is: 0, then one more for each replay */
  private round = 0;
  /** Whether a player has left, so the game can't be replayed with everyone */
  private someoneLeft = false;
  /** Ids of players who have left, who can't be sent messages */
  private gone = new Set<number>();
  private create?: CreateGame;
  private rng: Random = Math.random;
  private closed = false;
  private startedAt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  /** Messages are handled one at a time, since starting the game can take a while */
  private queue: Promise<void> = Promise.resolve();

  /** Whether this surface is watching the game rather than playing in it */
  readonly watching: boolean;

  constructor(
    private channel: Channel<ClientMessage, ServerMessage>,
    private createGame: GameFactory,
    name: string,
    opts: { watch?: boolean } = {},
  ) {
    super();
    this.watching = opts.watch === true;
    channel.onMessage((raw) => {
      this.queue = this.queue.then(() => this.receive(raw));
    });
    channel.onClose(() => {
      this.closed = true;
      clearTimeout(this.timer);
      this.dispatchTypedEvent("closed", null);
    });
    channel.send(
      this.watching
        ? { type: "join", name, watch: true }
        : { type: "join", name },
    );
  }

  /** Whether this surface's player can play now: always, in games played at the same time */
  get isMyTurn() {
    return (
      this.state != null &&
      !this.state.over &&
      (this.state.simultaneous === true || this.state.turn === this.me)
    );
  }

  /** Milliseconds since the game started here, which trails the relay's clock slightly */
  elapsed() {
    return Date.now() - this.startedAt;
  }

  /** Name of the player whose turn it is */
  get currentName() {
    return this.state?.players?.[this.state.turn ?? 0]?.name ?? "";
  }

  close() {
    clearTimeout(this.timer);
    this.channel.close();
  }

  /** Waits for the game to start */
  started(): Promise<State> {
    if (this.state) {
      return Promise.resolve(this.state);
    }
    return new Promise((resolve, reject) => {
      this.addTypedListener("start", resolve);
      this.addTypedListener("error", (message) => reject(new Error(message)));
      this.addTypedListener("closed", () =>
        reject(new Error(t("net.closedBeforeStart"))),
      );
    });
  }

  /** Applies the input as the player, at the time (by the game clock) */
  private apply(
    state: State,
    input: string,
    player: number,
    at: number,
  ): State {
    const [cmd, args] = parseInput(input);
    if (!handledEvent(state, cmd)) {
      return state;
    }
    // in games played at the same time, the turn is whoever's acting
    const acting = state.simultaneous ? { ...state, turn: player } : state;
    return withClock(
      () => at,
      () => runCommand(acting, cmd, ...args),
    );
  }

  /**
   * In timed games, once time's up, sends an empty play so every surface ends the game
   * (by the relay's time, which is never earlier than this surface's)
   */
  private scheduleEnd() {
    const endsAt = this.state?.endsAt;
    // the players end it; watchers can't play
    if (endsAt == null || this.watching) {
      return;
    }
    const delay = Math.max(0, endsAt - this.elapsed()) + 100;
    this.timer = setTimeout(() => {
      if (this.state && !this.state.over && !this.closed) {
        this.channel.send({ type: "submit", input: "" });
        // in case a play was still on its way
        this.scheduleEnd();
      }
    }, delay);
    this.timer.unref?.();
  }

  private local(state: State) {
    this.state = state;
    this.dispatchTypedEvent("local", state);
  }

  private reject(label: Label) {
    if (this.state) {
      this.local({
        ...this.state,
        messages: [],
        choices: undefined,
        invalidities: [{ label }],
      });
    }
  }

  /**
   * Asks to play the game again, once it's over, with the same settings and players and a
   * new seed. Every surface hears `start` again when it begins
   */
  replay() {
    const state = this.state;
    if (state == null) {
      this.dispatchTypedEvent("error", t("net.notStarted"));
    } else if (!state.over) {
      this.reject("invalid.notOver");
    } else if (this.someoneLeft) {
      this.reject("invalid.replayLeft");
    } else if (this.closed) {
      this.reject("invalid.disconnected");
    } else {
      this.channel.send({ type: "replay", round: this.round });
    }
  }

  /**
   * Finds the player a private message is for: by name (ignoring case and spaces), or else
   * the only one whose name starts with it
   */
  private recipient(name: string): { peer: PeerInfo } | { error: Label } {
    const key = nameKey(name);
    const others = this.players.filter(
      (p) => p.id !== this.id && !this.gone.has(p.id),
    );
    const exact = others.filter((p) => nameKey(p.name) === key);
    const matches = exact.length
      ? exact
      : others.filter((p) => key !== "" && nameKey(p.name).startsWith(key));
    if (matches.length === 1) {
      return { peer: matches[0] };
    }
    return {
      error:
        matches.length === 0
          ? { key: "invalid.noSuchPlayer", opts: { name } }
          : {
              key: "invalid.ambiguousPlayer",
              opts: { name, names: matches.map((p) => p.name).join(", ") },
            },
    };
  }

  /** Sends a chat message, to everyone or (by name) to one other player */
  chat(text: string, to?: string) {
    const fail = (label: Label) =>
      this.state
        ? this.reject(label)
        : this.dispatchTypedEvent("error", t(label));
    if (this.watching) {
      return fail("invalid.watching");
    }
    if (text === "") {
      return fail("invalid.chatFormat");
    }
    if (this.closed) {
      return fail("invalid.disconnected");
    }
    if (to == null) {
      this.channel.send({ type: "chat", text });
      return;
    }
    const found = this.recipient(to);
    if ("error" in found) {
      return fail(found.error);
    }
    this.channel.send({ type: "chat", text, to: found.peer.id });
  }

  /** Handles a line typed by this surface's player */
  handleInput = (line: string) => {
    const trimmed = line.trim();
    const chat = parseChat(trimmed);
    if (chat) {
      this.chat(chat.text, chat.to);
      return;
    }
    const state = this.state;
    if (state == null) {
      this.dispatchTypedEvent("error", t("net.notStarted"));
      return;
    }
    // typing the number of an offered choice is the same as typing its input
    const choice = /^\d+$/.test(trimmed)
      ? state.choices?.[parseInt(trimmed, 10) - 1]
      : undefined;
    const input = choice?.input ?? trimmed;
    const [cmd, args] = parseInput(input);
    if (cmd === "replay" && !handledEvent(state, cmd)) {
      this.replay();
      return;
    }
    if (!handledEvent(state, cmd)) {
      this.dispatchTypedEvent("unhandledCommand", [cmd, args]);
      return;
    }
    if (this.watching) {
      return this.reject("invalid.watching");
    }
    if (this.closed) {
      return this.reject("invalid.disconnected");
    }
    if (state.over) {
      return this.reject("invalid.gameOver");
    }
    if (!this.isMyTurn) {
      return this.reject({
        key: "invalid.notYourTurn",
        opts: { name: this.currentName },
      });
    }
    // try the play on a copy; randomness used here (e.g. drawing tiles) is thrown away,
    // so it mustn't come from the game's shared random source
    const trial = withRandom(Math.random, () =>
      this.apply(state, input, this.me, this.elapsed()),
    );
    if (trial.invalidities.length > 0 || (trial.choices?.length ?? 0) > 0) {
      // nothing changed in the game, so this is safe to show without telling anyone
      return this.local(trial);
    }
    this.channel.send({ type: "submit", input });
  };

  private async receive(raw: unknown) {
    const message = parseServerMessage(raw);
    if (message == null) {
      this.dispatchTypedEvent("error", t("net.invalidRelayMessage"));
      return;
    }
    switch (message.type) {
      case "welcome":
        this.id = message.id;
        return;
      case "lobby":
        this.players = message.players;
        this.expected = message.expected;
        this.dispatchTypedEvent("lobby", {
          players: message.players,
          expected: message.expected,
        });
        return;
      case "start": {
        this.players = message.players;
        this.me = message.players.findIndex((p) => p.id === this.id);
        this.rng = seededRandom(message.seed);
        this.round = message.round;
        this.seq = 0;
        clearTimeout(this.timer);
        const names = message.players.map((p) => p.name);
        try {
          // replays have the same settings, so what was loaded for them is kept
          this.create ??= await this.createGame(message.config);
          const create = this.create;
          // the game clock starts at 0, when the relay started the game
          this.startedAt = Date.now();
          this.state = withRandom(this.rng, () =>
            withClock(
              () => 0,
              () => create(names),
            ),
          );
        } catch (e) {
          this.dispatchTypedEvent(
            "error",
            `Couldn't start the game: ${(e as Error).message}`,
          );
          this.close();
          return;
        }
        this.scheduleEnd();
        this.dispatchTypedEvent("start", this.state);
        return;
      }
      case "play": {
        if (this.state == null || message.seq !== this.seq + 1) {
          this.dispatchTypedEvent("error", t("net.outOfSync"));
          this.close();
          return;
        }
        this.seq = message.seq;
        const state = this.state;
        // plays out of turn are ignored, by every surface alike
        if (
          state.over ||
          (!state.simultaneous && state.turn !== message.player)
        ) {
          return;
        }
        this.state = withRandom(this.rng, () =>
          this.apply(state, message.input, message.player, message.at),
        );
        this.dispatchTypedEvent("play", {
          player: message.player,
          input: message.input,
          mine: message.player === this.me,
        });
        return;
      }
      case "chat": {
        const name = (id: number) =>
          this.players.find((p) => p.id === id)?.name ?? "";
        this.dispatchTypedEvent("chat", {
          from: name(message.from),
          text: message.text,
          ...(message.to != null ? { to: name(message.to) } : {}),
          mine: message.from === this.id,
        });
        return;
      }
      case "left":
        this.someoneLeft = true;
        this.gone.add(message.id);
        if (this.state && !this.state.over) {
          this.state = addMessages(
            { ...this.state, over: true, choices: undefined },
            { key: "message.playerLeft", opts: { name: message.name } },
          );
        }
        this.dispatchTypedEvent("left", { name: message.name });
        return;
      case "error":
        this.dispatchTypedEvent("error", message.message);
        return;
    }
  }
}
