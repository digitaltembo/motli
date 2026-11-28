import { randomSeed } from "../random";
import { Channel } from "./channel";
import {
  ClientMessage,
  parseClientMessage,
  PeerInfo,
  ServerMessage,
} from "./protocol";
import { t } from "../text";

export type RelayOpts = {
  /** Number of players to wait for before starting */
  players: number;
  /** Game settings passed on to every surface when the game starts */
  config: unknown;
  /** Seed for the game's randomness; random by default (and always, for replays) */
  seed: number;
};

const MAX_NAME = 32;
const MAX_INPUT = 1000;

type Peer = PeerInfo & {
  channel: Channel<ServerMessage, ClientMessage>;
  joined: boolean;
  /** Joined to watch, not play: hears everything, but takes no seat */
  watching: boolean;
};

/**
 * Seats surfaces as players, starts the game once enough have joined, and then broadcasts
 * every submitted input to everyone with a sequence number, so all surfaces apply plays in
 * the same order. It knows nothing about the game's rules: each surface checks plays itself.
 *
 * Surfaces can also join to watch (e.g. a shared screen showing the board, while everyone
 * plays from their phones): watchers don't count towards the players, and can't play or
 * chat, but hear everything players do, and can ask for a replay
 */
export class Relay {
  private peers: Peer[] = [];
  private nextId = 1;
  private seq = 0;
  private started?: { players: Peer[]; at: number };
  /** How many times the game has been replayed */
  private round = 0;
  readonly expected: number;
  private readonly config: unknown;
  private readonly seed: number;

  constructor(opts: Partial<RelayOpts> & Pick<RelayOpts, "config">) {
    this.expected = Math.max(2, opts.players ?? 2);
    this.config = opts.config;
    this.seed = opts.seed ?? randomSeed();
  }

  get isStarted() {
    return this.started != null;
  }

  /** Accepts a surface's connection */
  connect(channel: Channel<ServerMessage, ClientMessage>) {
    const peer: Peer = {
      id: this.nextId++,
      name: "",
      channel,
      joined: false,
      watching: false,
    };
    this.peers.push(peer);
    channel.onMessage((raw) => {
      const message = parseClientMessage(raw);
      if (message == null) {
        channel.send({ type: "error", message: t("net.invalidMessage") });
        return;
      }
      this.handle(peer, message);
    });
    channel.onClose(() => this.disconnect(peer));
  }

  private broadcast(message: ServerMessage, peers = this.audience()) {
    for (const p of peers) {
      p.channel.send(message);
    }
  }

  /** The players: those who joined to play, and once started, those still playing */
  private seated() {
    return (
      this.started?.players ?? this.peers.filter((p) => p.joined && !p.watching)
    );
  }

  /** Everyone who hears what happens: the players, and anyone watching */
  private audience() {
    return [...this.seated(), ...this.peers.filter((p) => p.watching)];
  }

  private info(peers: Peer[]): PeerInfo[] {
    return peers.map(({ id, name }) => ({ id, name }));
  }

  private handle(peer: Peer, message: ClientMessage) {
    switch (message.type) {
      case "join": {
        if (this.started) {
          peer.channel.send({
            type: "error",
            message: t("net.alreadyStarted"),
          });
          peer.channel.close();
          return;
        }
        if (peer.joined) {
          return;
        }
        if (message.watch) {
          peer.name = message.name.trim().substring(0, MAX_NAME);
          peer.joined = true;
          peer.watching = true;
          peer.channel.send({
            type: "welcome",
            id: peer.id,
            expected: this.expected,
          });
          peer.channel.send({
            type: "lobby",
            players: this.info(this.seated()),
            expected: this.expected,
          });
          return;
        }
        // keep names distinct, so players can tell each other apart
        const base =
          message.name.trim().substring(0, MAX_NAME) || `player ${peer.id}`;
        const taken = new Set(this.seated().map((p) => p.name));
        let name = base;
        for (let n = 2; taken.has(name); n++) {
          name = `${base} (${n})`;
        }
        peer.name = name;
        peer.joined = true;
        peer.channel.send({
          type: "welcome",
          id: peer.id,
          expected: this.expected,
        });
        const seated = this.seated();
        this.broadcast({
          type: "lobby",
          players: this.info(seated),
          expected: this.expected,
        });
        if (seated.length >= this.expected) {
          this.start(seated, this.seed);
        }
        return;
      }
      case "replay": {
        const players = this.started?.players ?? [];
        // only once per round, by a player or watcher, while everyone who started is still here
        if (
          message.round !== this.round ||
          !(players.includes(peer) || peer.watching) ||
          players.length < this.expected
        ) {
          return;
        }
        this.round++;
        this.start(players, randomSeed());
        return;
      }
      case "chat": {
        const seated = this.seated();
        if (!seated.includes(peer)) {
          return;
        }
        if (message.text.length > MAX_INPUT) {
          peer.channel.send({ type: "error", message: t("net.inputTooLong") });
          return;
        }
        const chat: ServerMessage = {
          type: "chat",
          from: peer.id,
          text: message.text,
          ...(message.to != null ? { to: message.to } : {}),
        };
        if (message.to == null) {
          this.broadcast(chat);
          return;
        }
        const to = seated.find((p) => p.id === message.to);
        if (to == null) {
          peer.channel.send({ type: "error", message: t("net.noSuchPlayer") });
          return;
        }
        // echoed to the sender, so it knows it was sent
        this.broadcast(chat, to === peer ? [peer] : [to, peer]);
        return;
      }
      case "submit": {
        if (message.input.length > MAX_INPUT) {
          peer.channel.send({ type: "error", message: t("net.inputTooLong") });
          return;
        }
        if (peer.watching) {
          peer.channel.send({ type: "error", message: t("net.watching") });
          return;
        }
        const index = this.started?.players.indexOf(peer) ?? -1;
        if (index < 0) {
          peer.channel.send({
            type: "error",
            message: t("net.notStarted"),
          });
          return;
        }
        this.broadcast({
          type: "play",
          seq: ++this.seq,
          player: index,
          input: message.input,
          at: Date.now() - (this.started?.at ?? 0),
        });
        return;
      }
    }
  }

  /** Starts the game (again), numbering its plays from 1 */
  private start(players: Peer[], seed: number) {
    this.started = { players, at: Date.now() };
    this.seq = 0;
    this.broadcast({
      type: "start",
      seed,
      players: this.info(players),
      config: this.config,
      round: this.round,
    });
  }

  private disconnect(peer: Peer) {
    const wasSeated = !peer.watching && this.seated().includes(peer);
    this.peers = this.peers.filter((p) => p !== peer);
    if (!wasSeated) {
      return;
    }
    if (this.started) {
      const others = this.started.players.filter((p) => p !== peer);
      this.started.players = others;
      this.broadcast({ type: "left", id: peer.id, name: peer.name });
    } else {
      peer.joined = false;
      this.broadcast({
        type: "lobby",
        players: this.info(this.seated()),
        expected: this.expected,
      });
    }
  }
}
