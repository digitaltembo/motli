import {
  enterLobby as coreEnterLobby,
  isLobbyCode,
  lobbyAddress,
  LobbyError,
  openLobby as coreOpenLobby,
  parseLobbyAddress,
  tidyLobbyCode,
  withServerIce,
} from "@motli/core";
import { say } from "../text";

/**
 * The motli server (go/server): lobbies, so players can join with a short code instead of
 * swapping invite and reply codes, ICE servers to connect through, and somewhere to save
 * game definitions and set games to share by id. Games are still played peer to peer; the
 * server only introduces the players.
 *
 * It's optional: see serverInfo. It's where the page came from, unless the build says otherwise (VITE_MOTLI_SERVER, e.g.
 * for the Tauri apps, which are served from the app itself)
 */
const BASE: string =
  (import.meta as { env?: Record<string, string | undefined> }).env
    ?.VITE_MOTLI_SERVER ?? "";

function api(path: string) {
  return `${BASE}/api/${path}`;
}

/** What a motli server offers */
export type ServerInfo = {
  lobbies: boolean;
  /** Sharing games (their definitions) */
  games: boolean;
  /** Sharing set games (puzzles written for a game) */
  sets: boolean;
  turn: boolean;
};

let info: Promise<ServerInfo | undefined> | undefined;

/**
 * The motli server, if there is one: everything works without it (invites are swapped by
 * hand, puzzles shared as files), so it's only a convenience when it's there. Asked once
 */
export function serverInfo(): Promise<ServerInfo | undefined> {
  info ??= (async () => {
    try {
      const res = await fetch(api("info"), {
        signal: AbortSignal.timeout(3000),
      });
      // a page served without the server answers with the page itself, or nothing
      const body = res.ok ? ((await res.json()) as { motli?: number }) : {};
      return body.motli ? (body as unknown as ServerInfo) : undefined;
    } catch {
      return undefined;
    }
  })();
  return info;
}

/**
 * Lobbies on the server, from core's client (shared with the terminals): BASE is empty when
 * the page came from the server itself, which core takes to mean the page's own origin
 */
export function openLobby(opts: { password?: string; info?: unknown }) {
  return coreOpenLobby(BASE, opts);
}

export function enterLobby(code: string, password?: string) {
  return coreEnterLobby(BASE, code, password);
}

/**
 * The lobby the page was opened to join, if any: its link is the server's address and its
 * code (e.g. motli.example/K7QXM), as the terminals print it. Read once, and taken out of
 * the address, so reloading doesn't join again
 */
const linked: { code?: string; password?: string } = (() => {
  const loc = globalThis.location;
  if (!loc) {
    return {};
  }
  const lobby = parseLobbyAddress(loc.href);
  if (!lobby) {
    return {};
  }
  // a scanned link can carry the password too, after the #, which never reaches the server
  const password =
    new URLSearchParams(loc.hash.replace(/^#/, "")).get("password") ??
    undefined;
  const url = new URL(loc.href);
  url.searchParams.delete("lobby");
  url.pathname = url.pathname.replace(/[^/]*\/?$/, "");
  url.hash = "";
  history.replaceState(null, "", url);
  return { code: lobby.code, password };
})();
export const linkedLobby: string | undefined = linked.code;
/** The password in the lobby's link, if it had one (see lobbyJoinUrl) */
export const linkedPassword: string | undefined = linked.password;

/**
 * A lobby's address, e.g. motli.example/K7QXM: what terminals join with, and a link that
 * opens it to join in a browser
 */
export function lobbyLink(code: string) {
  return lobbyAddress(
    BASE || (globalThis.location?.origin ?? "http://localhost"),
    code,
  );
}

/**
 * A full link that opens the lobby to join in a browser, with its password if it has one,
 * so that scanning it (as a QR code) is all a player need do: unlike lobbyLink, it always
 * has its scheme, for phones to know it's a link
 */
export function lobbyJoinUrl(code: string, password?: string) {
  const base = (
    BASE ||
    (globalThis.location?.origin ?? "http://localhost")
  ).replace(/\/+$/, "");
  const url = new URL(`${base}/${encodeURIComponent(code)}`);
  if (password) {
    url.hash = new URLSearchParams({ password }).toString();
  }
  return url.toString();
}

/**
 * Whether a link to this page can only be opened on this computer (e.g. the dev server at
 * localhost), so phones can't scan their way in
 */
export function linksAreLocal() {
  const host = BASE
    ? new URL(BASE, globalThis.location?.href).hostname
    : (globalThis.location?.hostname ?? "localhost");
  return /^(localhost|127(\.\d+){3}|\[::1\]|::1)$/i.test(host);
}

export type { LobbyHost } from "@motli/core";
export { isLobbyCode, LobbyError, tidyLobbyCode as tidyCode, withServerIce };

/** Something shared by id: a game's definition, or a set game */
export type Share = {
  id: string;
  title: string;
  content: string;
  created: string;
  updated: string;
};

/** What the server says when asked for something it doesn't have (e.g. taken down since) */
export class NotShared extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(api(path), init);
  } catch {
    throw new Error(say("server.unreachable"));
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const message = body.error ?? say("server.status", { status: res.status });
    throw res.status === 404 ? new NotShared(message) : new Error(message);
  }
  return body;
}

const json = (method: string, body: unknown, token?: string): RequestInit => ({
  method,
  headers: {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  },
  body: JSON.stringify(body),
});

/** One kind of thing that can be shared, kept apart on the server from the other */
export type Collection = {
  /** Shares something, giving its id and the token for changing it (which only its sharer has) */
  save: (content: string, title?: string) => Promise<Share & { token: string }>;
  load: (id: string) => Promise<Share>;
  update: (
    id: string,
    token: string,
    content: string,
    title?: string,
  ) => Promise<Share>;
  remove: (id: string, token: string) => Promise<void>;
  /** A link that opens it */
  link: (id: string) => string;
  /** The id in a link that opens one, if the page was opened with one */
  linked: (search: string) => string | undefined;
};

function collection(path: string, param: string): Collection {
  const one = (id: string) =>
    `${path}/${encodeURIComponent(tidyLobbyCode(id))}`;
  return {
    save: (content, title) => request(path, json("POST", { content, title })),
    load: (id) => request(one(id)),
    update: (id, token, content, title) =>
      request(one(id), json("PUT", { content, title }, token)),
    remove: (id, token) =>
      request(one(id), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }),
    link: (id) => {
      const url = new URL(globalThis.location?.href ?? "http://localhost/");
      url.search = new URLSearchParams({ [param]: id }).toString();
      url.hash = "";
      return url.toString();
    },
    linked: (search) => new URLSearchParams(search).get(param) ?? undefined,
  };
}

/** Games, as their YAML: a link opens one in the editor, to save as one of your own */
export const sharedGames = collection("games", "game");

/** Set games, as core's encodeSharedGame writes them: a link plays the current puzzle */
export const sharedSets = collection("sets", "set");
