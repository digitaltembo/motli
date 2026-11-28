import { t } from "../text";

/**
 * Lobbies on a motli server (go/server), for every surface: a host opens one and gets a
 * short code, players join with it (and a password, if the host set one), and the server
 * passes the WebRTC invite and reply codes between them, so nobody copies them by hand.
 * Games are still played peer to peer; the server only introduces the players.
 *
 * Uses the WebSocket built into browsers and Node (22 and later). A server is named by its
 * address: https://motli.example, or just motli.example, and a lobby on it by the two
 * together, motli.example/K7QXM, which is also a link that opens the lobby in a browser
 */

/** ICE servers, as each surface's IceOpts */
export type LobbyIce = {
  stun: string[];
  turn?: { urls: string; username?: string; credential?: string };
};

/** A lobby code (or share id) as typed: upper case, without spaces or dashes */
export function tidyLobbyCode(code: string) {
  return code.toUpperCase().replace(/[\s-]+/g, "");
}

/** Lobby codes: five characters, leaving out those easily mistaken (0/O, 1/I/L) */
const LOBBY_CODE = /^[2-9A-HJKMNP-Z]{5}$/;

/** Whether something typed looks like a lobby code */
export function isLobbyCode(code: string) {
  return LOBBY_CODE.test(tidyLobbyCode(code));
}

/** Hosts reached over plain http (and ws) by default: this machine, or one on its network */
function isLocal(host: string) {
  return (
    /^(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)$/i.test(host) ||
    /\.(localhost|local|test)$/i.test(host)
  );
}

/** Whether text without a scheme starts with something that looks like a host name */
function looksLikeHost(text: string) {
  const host = text.split(/[/?#]/)[0];
  return (
    !text.startsWith(".") &&
    (host.includes(".") || host.includes(":") || /^localhost$/i.test(host))
  );
}

function toUrl(text: string): URL | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }
  let withScheme = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    if (!looksLikeHost(trimmed)) {
      return undefined;
    }
    const host = trimmed.split(/[/?#:]/)[0];
    withScheme = `${isLocal(host) ? "http" : "https"}://${trimmed}`;
  }
  try {
    const url = new URL(withScheme);
    return ["http:", "https:", "ws:", "wss:"].includes(url.protocol)
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/** A server's address as written (e.g. motli.example), as a URL to reach it at */
export function serverUrl(text: string): string {
  const url = toUrl(text);
  if (!url) {
    throw new Error(t({ key: "lobby.badServer", opts: { server: text } }));
  }
  url.protocol = url.protocol === "wss:" ? "https:" : url.protocol;
  url.protocol = url.protocol === "ws:" ? "http:" : url.protocol;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

/**
 * A lobby's address, e.g. motli.example/K7QXM (or https://motli.example/?lobby=K7QXM): the
 * server it's on, and its code. Undefined for anything else, e.g. a unix socket's path
 */
export function parseLobbyAddress(
  text: string,
): { server: string; code: string } | undefined {
  const url = toUrl(text);
  if (!url) {
    return undefined;
  }
  const segments = url.pathname.split("/").filter(Boolean);
  const fromQuery = url.searchParams.get("lobby");
  const code = tidyLobbyCode(fromQuery ?? segments.pop() ?? "");
  if (!isLobbyCode(code)) {
    return undefined;
  }
  url.pathname = segments.join("/");
  url.search = "";
  url.hash = "";
  return { server: serverUrl(url.toString()), code };
}

/** How to write a lobby's address, for players to join with: as short as it can be */
export function lobbyAddress(server: string, code: string): string {
  const url = new URL(serverUrl(server));
  const local = isLocal(url.hostname);
  // the scheme can go when it's the one assumed without it
  const scheme =
    (url.protocol === "https:" && !local) || (url.protocol === "http:" && local)
      ? ""
      : `${url.protocol}//`;
  return `${scheme}${url.host}${url.pathname.replace(/\/+$/, "")}/${code}`;
}

/** Why a lobby couldn't be opened or joined, as the server says */
export class LobbyError extends Error {
  constructor(
    message: string,
    readonly reason?: "notFound" | "password" | "full" | "busy" | "invalid",
  ) {
    super(message);
  }
}

type LobbyMessage = {
  type: string;
  code?: string;
  peer?: number;
  data?: string;
  info?: unknown;
  ice?: LobbyIce;
  reason?: LobbyError["reason"] | "kicked";
  message?: string;
};

/**
 * The websocket URL of a path on a server: `server` is its address, or empty for the one the
 * page came from (in a browser)
 */
function socketUrl(server: string, path: string) {
  const base = server
    ? serverUrl(server)
    : (globalThis as { location?: { origin: string } }).location?.origin;
  if (!base) {
    throw new LobbyError(t("lobby.noServer"));
  }
  const url = new URL(`${base}/api/${path}`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.toString();
}

/** Opens a socket, says hello, and waits for the answer to it */
function connect(
  url: string,
  hello: object,
  answer: string,
): Promise<{ ws: WebSocket; first: LobbyMessage }> {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket === "undefined") {
      reject(new LobbyError(t("lobby.noWebSocket")));
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      reject(e);
      return;
    }
    const unreachable = () =>
      reject(new LobbyError(t({ key: "lobby.unreachable", opts: { url } })));
    ws.addEventListener("error", unreachable);
    ws.addEventListener("close", unreachable);
    ws.addEventListener("open", () => ws.send(JSON.stringify(hello)));
    ws.addEventListener(
      "message",
      (e) => {
        ws.removeEventListener("error", unreachable);
        ws.removeEventListener("close", unreachable);
        const m = JSON.parse(String(e.data)) as LobbyMessage;
        if (m.type === answer) {
          resolve({ ws, first: m });
        } else {
          ws.close();
          const reason = m.reason === "kicked" ? undefined : m.reason;
          reject(new LobbyError(m.message ?? t("lobby.refused"), reason));
        }
      },
      { once: true },
    );
  });
}

function listen(ws: WebSocket, handle: (m: LobbyMessage) => void) {
  ws.addEventListener("message", (e) => {
    try {
      handle(JSON.parse(String(e.data)) as LobbyMessage);
    } catch {
      // not ours to read
    }
  });
}

/** The host's side of a lobby, open until it's closed */
export type LobbyHost = {
  /** For players to join with */
  code: string;
  /** ICE servers the server offers, TURN included if it runs one */
  ice?: LobbyIce;
  /** A player has joined the lobby: send them an invite */
  onPeer: (handle: (peer: number) => void) => void;
  /** A player sent a reply */
  onSignal: (handle: (peer: number, data: string) => void) => void;
  /** A player left the lobby (after connecting, or giving up) */
  onGone: (handle: (peer: number) => void) => void;
  /** The lobby closed, e.g. the connection to the server dropped */
  onClosed: (handle: () => void) => void;
  signal: (peer: number, data: string) => void;
  /** Sends a player away (e.g. the game's full) */
  kick: (peer: number) => void;
  close: () => void;
};

/**
 * Opens a lobby on a server (empty for the one the page came from), with a password players
 * need to join it if one's given. `info` is shown to players before they join
 */
export async function openLobby(
  server: string,
  opts: { password?: string; info?: unknown },
): Promise<LobbyHost> {
  const { ws, first } = await connect(
    socketUrl(server, "lobbies/new"),
    { type: "create", password: opts.password || undefined, info: opts.info },
    "created",
  );
  const peers: ((peer: number) => void)[] = [];
  const signals: ((peer: number, data: string) => void)[] = [];
  const gone: ((peer: number) => void)[] = [];
  listen(ws, (m) => {
    if (m.type === "peer" && m.peer) {
      peers.forEach((h) => h(m.peer!));
    } else if (m.type === "signal" && m.peer && m.data) {
      signals.forEach((h) => h(m.peer!, m.data!));
    } else if (m.type === "gone" && m.peer) {
      gone.forEach((h) => h(m.peer!));
    }
  });
  const send = (m: object) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(m));
    }
  };
  return {
    code: first.code!,
    ice: first.ice,
    onPeer: (h) => peers.push(h),
    onSignal: (h) => signals.push(h),
    onGone: (h) => gone.push(h),
    onClosed: (h) => ws.addEventListener("close", () => h()),
    signal: (peer, data) => send({ type: "signal", peer, data }),
    kick: (peer) => send({ type: "kick", peer }),
    close: () => ws.close(),
  };
}

/** A player's side of a lobby, until they've connected to the host */
export type LobbyGuest = {
  info: unknown;
  ice?: LobbyIce;
  /** The host's invite code, once it's sent */
  invite: Promise<string>;
  signal: (data: string) => void;
  close: () => void;
};

/** Joins a lobby on a server (empty for the one the page came from) by its code */
export async function enterLobby(
  server: string,
  code: string,
  password?: string,
): Promise<LobbyGuest> {
  const { ws, first } = await connect(
    socketUrl(
      server,
      `lobbies/${encodeURIComponent(tidyLobbyCode(code))}/join`,
    ),
    { type: "join", password: password || undefined },
    "joined",
  );
  const invite = new Promise<string>((resolve, reject) => {
    listen(ws, (m) => {
      if (m.type === "signal" && m.data) {
        resolve(m.data);
      } else if (m.type === "closed") {
        reject(
          new LobbyError(
            t(m.reason === "kicked" ? "lobby.gameFull" : "lobby.closed"),
          ),
        );
      }
    });
    ws.addEventListener("close", () => reject(new LobbyError(t("lobby.lost"))));
  });
  // nobody need wait on it to see it fail
  invite.catch(() => {});
  return {
    info: first.info,
    ice: first.ice,
    invite,
    signal: (data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "signal", data }));
      }
    },
    close: () => ws.close(),
  };
}

/**
 * ICE servers to use: the server's (its own STUN, and TURN if it runs one) alongside any the
 * player set, whose TURN server is used rather than the server's if they gave one
 */
export function withServerIce<I extends LobbyIce>(
  mine: I,
  server?: LobbyIce,
): I {
  if (!server) {
    return mine;
  }
  return {
    ...mine,
    stun: [...new Set([...server.stun, ...mine.stun])],
    turn: mine.turn ?? server.turn,
  };
}
