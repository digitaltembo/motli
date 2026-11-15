/**
 * Computer players in online games. The host seats a computer in its relay, where it joins
 * like anyone else, over an in-memory channel, and plays by typing input into its own
 * session. So it's a player like any other to every surface, and nothing about it has to be
 * shown or synced specially: its plays are ordered and broadcast like everyone's
 */
import { channelPair } from "../net/channel";
import { ClientMessage, ServerMessage } from "../net/protocol";
import { Relay } from "../net/relay";
import { GameFactory, NetSession } from "../net/session";
import { computerMove, ComputerOpts } from "./computer";

/** How well, and how quickly, a computer plays */
export type Difficulty = {
  /** How well it chooses, from 0 to 1 (see ComputerOpts) */
  strength: number;
  /** In games taking turns: seconds it takes to think before each play */
  think: number;
  /** In games played at once: seconds it takes over each play, on average */
  pace: number;
};

/** The levels computers come in */
export const DIFFICULTIES = {
  easy: { strength: 0.3, think: 2, pace: 12 },
  medium: { strength: 0.7, think: 1.5, pace: 7 },
  hard: { strength: 1, think: 1, pace: 4 },
} as const satisfies Record<string, Difficulty>;

export type DifficultyName = keyof typeof DIFFICULTIES;

export const DIFFICULTY_NAMES = Object.keys(DIFFICULTIES) as DifficultyName[];

export type ComputerPeerOpts = {
  /** What the computer is called; the relay keeps names distinct */
  name: string;
  /** A level, or how it plays exactly */
  difficulty: DifficultyName | Difficulty;
};

/** A computer seated in a relay, playing as soon as (and for as long as) it can */
export class ComputerPeer {
  readonly session: NetSession;
  private readonly level: Difficulty;
  private timer?: ReturnType<typeof setTimeout>;
  private retries = 0;

  constructor(
    relay: Relay,
    createGame: GameFactory,
    opts: Partial<ComputerPeerOpts> = {},
  ) {
    const { difficulty = "medium" } = opts;
    this.level =
      typeof difficulty === "string" ? DIFFICULTIES[difficulty] : difficulty;
    const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
    relay.connect(relaySide);
    this.session = new NetSession(mine, createGame, opts.name ?? "computer");
    this.session.addTypedListener("start", () => this.schedule());
    this.session.addTypedListener("play", ({ mine }) => {
      if (mine) {
        this.retries = 0;
      }
      this.schedule();
    });
    // a play it tried was turned down (the game changed as it thought): think again
    this.session.addTypedListener("local", () => {
      if (++this.retries < 5) {
        this.schedule(true);
      }
    });
    this.session.addTypedListener("closed", () => this.stop());
    this.session.addTypedListener("left", () => this.stop());
  }

  /** Leaves the game */
  close() {
    this.stop();
    this.session.close();
  }

  private stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Plays once it's had time to think, if it's its turn (or the game's played at once) */
  private schedule(again = false) {
    const s = this.session.state;
    if (s == null || s.over) {
      return this.stop();
    }
    if (this.timer && !again) {
      // already thinking (in games played at once, it plays every so often regardless)
      return;
    }
    if (!this.session.isMyTurn) {
      return;
    }
    const seconds = s.simultaneous ? this.level.pace : this.level.think;
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.play();
      },
      seconds * 1000 * (0.5 + Math.random()),
    );
    this.timer.unref?.();
  }

  private play() {
    const s = this.session.state;
    if (s == null || s.over || !this.session.isMyTurn) {
      return;
    }
    const opts: Partial<ComputerOpts> = {
      strength: this.level.strength,
      player: this.session.me,
    };
    const move = computerMove(s, opts);
    if (move) {
      this.session.handleInput(move.input);
    } else if (!s.simultaneous) {
      // nothing it knows how to do is allowed: an empty line passes, so the game goes on
      this.session.handleInput("");
    }
    if (s.simultaneous) {
      // carry on, whether or not that worked (there may be nothing to do until a draw)
      this.schedule();
    }
  }
}
