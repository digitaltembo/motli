/**
 * Messages for playing a game across several surfaces (one per player). Every surface runs
 * its own copy of the game, started from the same seed and settings, and a relay puts every
 * player's input into one order and broadcasts it, so every copy applies the same plays in
 * the same order and stays in sync. Messages are plain JSON objects
 */

/** A connected surface, by the id the relay gave it */
export type PeerInfo = { id: number; name: string };

/** Messages surfaces send to the relay */
export type ClientMessage =
  /**
   * Asks to be seated in the game, or with `watch`, to watch it without playing: a watcher
   * (e.g. a shared screen showing the board) hears everything players do, but takes no seat
   */
  | { type: "join"; name: string; watch?: boolean }
  /** A line of input for the game, e.g. "cat 8h" or "/swap qz" */
  | { type: "submit"; input: string }
  /**
   * Asks to play the game again, once it's over: the same settings and players, with a new
   * seed. `round` is the round being replayed (from `start`), so that several players asking
   * at once only restart it once
   */
  | { type: "replay"; round: number }
  /** A chat message for everyone, or just the player with id `to` */
  | { type: "chat"; text: string; to?: number };

/** Messages the relay sends to surfaces */
export type ServerMessage =
  /** Sent to a surface after it joins, with its id */
  | { type: "welcome"; id: number; expected: number }
  /** Who has joined so far, and how many players the game is waiting for */
  | { type: "lobby"; players: PeerInfo[]; expected: number }
  /**
   * Everyone is here: start the game. Players are in turn order, and `config` holds the
   * game's settings, in whatever form the surfaces agree on. Sent again for each replay, with
   * a new seed and the next `round` (counting from 0), after which plays are numbered afresh
   */
  | {
      type: "start";
      seed: number;
      players: PeerInfo[];
      config: unknown;
      round: number;
    }
  /**
   * A play, numbered in the order every surface must apply it, by the index of the player
   * in `start.players`, made `at` milliseconds after the game started (by the relay's clock)
   */
  | { type: "play"; seq: number; player: number; input: string; at: number }
  /** A surface disconnected */
  | { type: "left"; id: number; name: string }
  /**
   * A chat message from the player with id `from`, sent to everyone, or (if `to` is set) to
   * just that player, and echoed back to the sender
   */
  | { type: "chat"; from: number; text: string; to?: number }
  | { type: "error"; message: string };

export type Message = ClientMessage | ServerMessage;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v != null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isPeer = (v: unknown): v is PeerInfo =>
  isObj(v) && isInt(v.id) && isStr(v.name);
const isPeers = (v: unknown): v is PeerInfo[] =>
  Array.isArray(v) && v.every(isPeer);

/** Validates a message from a surface, returning null if it isn't one */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isObj(raw)) {
    return null;
  }
  switch (raw.type) {
    case "join":
      return isStr(raw.name)
        ? {
            type: "join",
            name: raw.name,
            ...(raw.watch === true ? { watch: true } : {}),
          }
        : null;
    case "submit":
      return isStr(raw.input) ? { type: "submit", input: raw.input } : null;
    case "replay":
      return isInt(raw.round) ? { type: "replay", round: raw.round } : null;
    case "chat":
      return isStr(raw.text) && (raw.to == null || isInt(raw.to))
        ? {
            type: "chat",
            text: raw.text,
            ...(isInt(raw.to) ? { to: raw.to } : {}),
          }
        : null;
  }
  return null;
}

/** Validates a message from the relay, returning null if it isn't one */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isObj(raw)) {
    return null;
  }
  switch (raw.type) {
    case "welcome":
      return isInt(raw.id) && isInt(raw.expected)
        ? { type: "welcome", id: raw.id, expected: raw.expected }
        : null;
    case "lobby":
      return isPeers(raw.players) && isInt(raw.expected)
        ? { type: "lobby", players: raw.players, expected: raw.expected }
        : null;
    case "start":
      return isInt(raw.seed) && isPeers(raw.players)
        ? {
            type: "start",
            seed: raw.seed,
            players: raw.players,
            config: raw.config,
            // relays from before replays don't send it
            round: isInt(raw.round) ? raw.round : 0,
          }
        : null;
    case "play":
      return isInt(raw.seq) &&
        isInt(raw.player) &&
        isStr(raw.input) &&
        isInt(raw.at)
        ? {
            type: "play",
            seq: raw.seq,
            player: raw.player,
            input: raw.input,
            at: raw.at,
          }
        : null;
    case "left":
      return isInt(raw.id) && isStr(raw.name)
        ? { type: "left", id: raw.id, name: raw.name }
        : null;
    case "chat":
      return isInt(raw.from) &&
        isStr(raw.text) &&
        (raw.to == null || isInt(raw.to))
        ? {
            type: "chat",
            from: raw.from,
            text: raw.text,
            ...(isInt(raw.to) ? { to: raw.to } : {}),
          }
        : null;
    case "error":
      return isStr(raw.message)
        ? { type: "error", message: raw.message }
        : null;
  }
  return null;
}

/** Encodes a message as a single line of JSON, for stream transports */
export function encodeLine(message: Message): string {
  return JSON.stringify(message) + "\n";
}

/**
 * Splits a stream of text into lines of JSON, buffering partial lines between chunks
 * (e.g. for sockets, which don't preserve message boundaries)
 */
export class LineDecoder {
  private buffer = "";

  /** @returns the JSON values of every complete line so far (undefined for lines that aren't JSON) */
  push(chunk: string): unknown[] {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    return lines
      .filter((line) => line.trim() !== "")
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return undefined;
        }
      });
  }
}
