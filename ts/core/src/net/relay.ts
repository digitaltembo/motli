import { randomSeed } from "../random";
import { Channel } from "./channel";
import {
  ClientMessage,
  parseClientMessage,
  PeerInfo,
  ServerMessage,
} from "./protocol";

export type RelayOpts = {
  /** Number of players to wait for before starting */
  players: number;
  /** Game settings passed on to every surface when the game starts */
  config: unknown;
  /** Seed for the game's randomness; random by default */
  seed: number;
};

const MAX_NAME = 32;
const MAX_INPUT = 1000;

type Peer = PeerInfo & {
  channel: Channel<ServerMessage, ClientMessage>;
  joined: boolean;
};

/**
 * Seats surfaces as players, starts the game once enough have joined, and then broadcasts
 * every submitted input to everyone with a sequence number, so all surfaces apply plays in
 * the same order. It knows nothing about the game's rules: each surface checks plays itself
 */
export class Relay {
  private peers: Peer[] = [];
  private nextId = 1;
  private seq = 0;
  private started?: { players: Peer[]; at: number };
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
    const peer: Peer = { id: this.nextId++, name: "", channel, joined: false };
    this.peers.push(peer);
    channel.onMessage((raw) => {
      const message = parseClientMessage(raw);
      if (message == null) {
        channel.send({ type: "error", message: "Invalid message" });
        return;
      }
      this.handle(peer, message);
    });
    channel.onClose(() => this.disconnect(peer));
  }

  private broadcast(message: ServerMessage, peers = this.seated()) {
    for (const p of peers) {
      p.channel.send(message);
    }
  }

  private seated() {
    return this.started?.players ?? this.peers.filter((p) => p.joined);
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
            message: "The game has already started",
          });
          peer.channel.close();
          return;
        }
        if (peer.joined) {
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
          this.started = { players: seated, at: Date.now() };
          this.broadcast({
            type: "start",
            seed: this.seed,
            players: this.info(seated),
            config: this.config,
          });
        }
        return;
      }
      case "submit": {
        if (message.input.length > MAX_INPUT) {
          peer.channel.send({ type: "error", message: "Input too long" });
          return;
        }
        const index = this.started?.players.indexOf(peer) ?? -1;
        if (index < 0) {
          peer.channel.send({
            type: "error",
            message: "The game hasn't started",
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

  private disconnect(peer: Peer) {
    const wasSeated = this.seated().includes(peer);
    this.peers = this.peers.filter((p) => p !== peer);
    if (!wasSeated) {
      return;
    }
    if (this.started) {
      const others = this.started.players.filter((p) => p !== peer);
      this.broadcast({ type: "left", id: peer.id, name: peer.name }, others);
      this.started.players = others;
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
