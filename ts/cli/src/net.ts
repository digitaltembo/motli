import { existsSync, unlinkSync } from "node:fs";
import { createConnection, createServer, Server, Socket } from "node:net";
import {
  Channel,
  channelPair,
  ClientMessage,
  ComputerPeer,
  encodeLine,
  LineDecoder,
  Message,
  NetSession,
  Relay,
  ServerMessage,
} from "@motli/core";
import { createInterface, Interface } from "node:readline";
import { Args } from "./parseArgs";
import {
  gameConfig,
  loadDefinition,
  parseGameConfig,
  prepareGame,
} from "./games";
import {
  acceptInvite,
  createInvite,
  DEFAULT_STUN,
  IceOpts,
  isCode,
} from "./webrtc";
import { say } from "./text";

const shutdownHandlers: (() => void)[] = [];

/**
 * Closes network connections, giving peers a moment to hear about it, before the process
 * exits (otherwise WebRTC peers only notice when the connection times out)
 */
export async function shutdown() {
  shutdownHandlers.splice(0).forEach((h) => h());
  await new Promise((resolve) => setTimeout(resolve, 300));
}

/** Asks for lines on the terminal, before the game takes it over */
function prompter() {
  let rl: Interface | undefined;
  return {
    ask: (question: string) =>
      new Promise<string>((resolve, reject) => {
        rl ??= createInterface({
          input: process.stdin,
          output: process.stdout,
        });
        rl.question(question, resolve);
        rl.once("close", () => reject(new Error(say("net.noInput"))));
      }),
    close: () => rl?.close(),
  };
}

/** Asks until the answer works, e.g. a pasted code that decodes */
async function askUntil<T>(
  ask: (q: string) => Promise<string>,
  question: string,
  use: (answer: string) => Promise<T>,
): Promise<T> {
  for (;;) {
    const answer = (await ask(question)).trim();
    if (!answer) {
      continue;
    }
    try {
      return await use(answer);
    } catch (e) {
      console.log(`${(e as Error).message}`);
    }
  }
}

function iceOpts(args: Args): IceOpts {
  const stun =
    args.stun == null
      ? [DEFAULT_STUN]
      : args.stun === "none"
        ? []
        : args.stun.split(",").map((s) => s.trim());
  return {
    stun,
    turn: args.turn
      ? {
          urls: args.turn,
          username: args["turn-username"],
          credential: args["turn-credential"],
        }
      : undefined,
  };
}

/** Whether the arguments host or join a game over WebRTC rather than a unix socket */
export function usesWebRtc(args: Args) {
  return args.webrtc || (args.join != null && isCode(args.join));
}

/** A channel carrying messages as lines of JSON over a socket */
export function socketChannel<Send extends Message, Receive>(
  socket: Socket,
): Channel<Send, Receive> {
  const decoder = new LineDecoder();
  socket.setEncoding("utf8");
  return {
    send: (message) => {
      if (!socket.destroyed) {
        socket.write(encodeLine(message));
      }
    },
    onMessage: (handler) =>
      socket.on("data", (chunk: string) => {
        // anything that isn't JSON is passed on as undefined, to be rejected as invalid
        decoder.push(chunk).forEach((m) => handler(m as Receive));
      }),
    onClose: (handler) => socket.on("close", () => handler()),
    close: () => socket.end(),
  };
}

/** Longest unix socket path most systems allow (macOS's limit; Linux's is 107) */
const MAX_SOCKET_PATH = 103;

function checkPath(path: string) {
  if (Buffer.byteLength(path) > MAX_SOCKET_PATH) {
    throw new Error(say("net.socketTooLong", { path, max: MAX_SOCKET_PATH }));
  }
}

function connect(path: string): Promise<Socket> {
  checkPath(path);
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
    socket.once("error", reject);
  });
}

/**
 * Starts a relay on a unix domain socket at the path, for other surfaces to join. Fails if
 * another game is already being hosted there; a socket left behind by a crashed host is
 * cleaned up
 */
export async function hostRelay(path: string, relay: Relay): Promise<Server> {
  checkPath(path);
  if (existsSync(path)) {
    const live = await connect(path).then(
      (socket) => {
        socket.destroy();
        return true;
      },
      () => false,
    );
    if (live) {
      throw new Error(say("net.alreadyHosted", { path }));
    }
    unlinkSync(path);
  }
  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    relay.connect(socketChannel<ServerMessage, ClientMessage>(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => resolve());
  });
  const cleanUp = () => {
    try {
      unlinkSync(path);
    } catch {
      // already gone
    }
  };
  process.on("exit", cleanUp);
  server.on("close", cleanUp);
  return server;
}

/**
 * Hosts (--host) or joins (--join) a networked game, as the arguments say, connecting this
 * surface to it as one of its players
 */
export async function startNetSession(args: Args): Promise<NetSession> {
  const factory = (config: unknown) => prepareGame(parseGameConfig(config));
  if (usesWebRtc(args)) {
    return args.host != null
      ? hostWebRtc(args, factory)
      : joinWebRtc(args, factory);
  }
  if (args.host != null || args.computers > 0) {
    const config = gameConfig(args);
    // check the settings work before anyone joins
    await prepareGame(config);
    const relay = new Relay({ players: hostPlayers(args), config });
    // alone with computers, no one else needs to connect
    if (args.host != null) {
      await hostRelay(args.host, relay);
    }
    // the host plays too, connected to the relay in memory
    const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
    relay.connect(relaySide);
    const session = new NetSession(mine, factory, args.name);
    seatComputers(relay, factory, args);
    return session;
  }
  const path = args.join as string;
  const socket = await connect(path).catch((e: NodeJS.ErrnoException) => {
    throw new Error(
      e.code === "ENOENT" || e.code === "ECONNREFUSED"
        ? say("net.noHost", { path })
        : e.message,
    );
  });
  socket.on("error", () => socket.destroy());
  return new NetSession(
    socketChannel<ClientMessage, ServerMessage>(socket),
    factory,
    args.name,
  );
}

/** How many people play a hosted game (the host included) */
function hostPeople(args: Args) {
  return Array.isArray(args.players)
    ? args.players.length
    : ((args.players as number | undefined) ?? (args.computers > 0 ? 1 : 2));
}

/** How many play a hosted game: its people, and computers */
function hostPlayers(args: Args) {
  const count = hostPeople(args) + args.computers;
  const definition = loadDefinition(args.game);
  if (count > definition.players.max) {
    throw new Error(
      say("net.tooManyPlayers", {
        game: definition.name,
        max: definition.players.max,
        count,
      }),
    );
  }
  return count;
}

/**
 * Seats the computer players (--computers) in the host's relay, where they join like
 * anyone else, after the host
 */
function seatComputers(
  relay: Relay,
  factory: (config: unknown) => ReturnType<typeof prepareGame>,
  args: Args,
) {
  for (let i = 0; i < args.computers; i++) {
    const computer = new ComputerPeer(relay, factory, {
      name: say("net.computerName", { difficulty: args.difficulty }),
      difficulty: args.difficulty,
    });
    shutdownHandlers.push(() => computer.close());
  }
}

/**
 * Hosts over WebRTC: the relay runs here, and each other player connects straight to it.
 * For each seat, prints an invite code to send to a player, then waits for the reply code
 * they send back
 */
async function hostWebRtc(
  args: Args,
  factory: (config: unknown) => ReturnType<typeof prepareGame>,
): Promise<NetSession> {
  const config = gameConfig(args);
  await prepareGame(config);
  const players = hostPlayers(args);
  const relay = new Relay({ players, config });
  const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
  relay.connect(relaySide);
  const session = new NetSession(mine, factory, args.name);
  seatComputers(relay, factory, args);
  const ice = iceOpts(args);
  const { ask, close } = prompter();

  console.log(
    say("net.hostingWebrtc", { game: config.definition.name, players }),
  );
  try {
    // computers are already seated: invite the people
    for (let seat = 2; seat <= hostPeople(args); seat++) {
      const invite = await createInvite(ice);
      console.log(say("net.invite", { seat, code: invite.code }));
      const channel = await askUntil(
        ask,
        say("net.askReply", { seat }),
        async (reply) => {
          console.log(say("net.connecting"));
          return invite.accept<ServerMessage, ClientMessage>(reply);
        },
      );
      shutdownHandlers.push(() => channel.close());
      relay.connect(channel);
      console.log(say("net.playerConnected", { seat }));
    }
  } finally {
    close();
  }
  return session;
}

/** Joins over WebRTC with the host's invite code, printing a reply code to send back */
async function joinWebRtc(
  args: Args,
  factory: (config: unknown) => ReturnType<typeof prepareGame>,
): Promise<NetSession> {
  const ice = iceOpts(args);
  const { ask, close } = prompter();
  try {
    const { reply, channel } = await askUntil(
      (q) =>
        args.join != null && isCode(args.join)
          ? Promise.resolve(args.join)
          : ask(q),
      say("net.askInvite"),
      (code) => acceptInvite<ClientMessage, ServerMessage>(code, ice),
    );
    console.log(say("net.reply", { code: reply }));
    const open = await channel;
    shutdownHandlers.push(() => open.close());
    console.log(say("net.connected"));
    return new NetSession(open, factory, args.name);
  } finally {
    close();
  }
}

/** Prints who's joined until the game starts, then resolves with the session */
export async function waitForPlayers(
  session: NetSession,
  args: Args,
): Promise<NetSession> {
  if (usesWebRtc(args)) {
    // instructions were given while connecting
  } else if (args.host == null && args.join == null) {
    // alone with computers, who are already seated
  } else if (args.host != null) {
    console.log(
      say("net.hosting", {
        game: loadDefinition(args.game).name,
        path: args.host,
      }),
    );
  } else {
    console.log(say("net.joined", { path: args.join }));
  }
  const showLobby = () => {
    if (session.state == null && session.players.length > 0) {
      console.log(
        say("net.lobby", {
          joined: session.players.length,
          expected: session.expected,
          names: session.players.map((p) => p.name).join(", "),
        }),
      );
    }
  };
  // the lobby may have already been announced (alone with computers, there's no wait)
  if (args.host != null || args.join != null) {
    showLobby();
    session.addTypedListener("lobby", showLobby);
  }
  await session.started();
  return session;
}
