import { useSyncExternalStore } from "react";
import { Collection, NotShared, sharedGames, sharedSets } from "../net/server";

/**
 * What's been shared online from this browser, games and set games kept apart, with the
 * tokens that let them be changed or taken down: the server only gives a token once, to
 * whoever shared it, so it's kept here (and lost with the browser's site data)
 */

export type ShareKind = "games" | "sets";

export type MyShare = {
  id: string;
  token: string;
  title: string;
  /** The id of the game shared, or that the puzzles were written for */
  gameId: string;
  updated: string;
};

const COLLECTIONS: Record<ShareKind, Collection> = {
  games: sharedGames,
  sets: sharedSets,
};
const KEYS: Record<ShareKind, string> = {
  games: "motli.sharedGames",
  sets: "motli.sharedSets",
};

function read(kind: ShareKind): MyShare[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS[kind]) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter(
          (s): s is MyShare =>
            typeof s?.id === "string" && typeof s?.token === "string",
        )
      : [];
  } catch {
    return [];
  }
}

const shares: Record<ShareKind, MyShare[]> = {
  games: read("games"),
  sets: read("sets"),
};
const listeners = new Set<() => void>();

function save(kind: ShareKind, next: MyShare[]) {
  shares[kind] = next;
  try {
    localStorage.setItem(KEYS[kind], JSON.stringify(next));
  } catch {
    // kept for this visit only
  }
  listeners.forEach((l) => l());
}

/** What's been shared from here, of a kind, re-rendering when it changes */
export function useMyShares(kind: ShareKind): MyShare[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shares[kind],
  );
}

export function myShare(kind: ShareKind, id: string): MyShare | undefined {
  return shares[kind].find((s) => s.id === id);
}

function remember(kind: ShareKind, share: MyShare) {
  save(kind, [share, ...shares[kind].filter((s) => s.id !== share.id)]);
}

function forget(kind: ShareKind, id: string) {
  save(
    kind,
    shares[kind].filter((s) => s.id !== id),
  );
}

/** Shares something new, remembering it here */
export async function share(
  kind: ShareKind,
  content: string,
  gameId: string,
  title?: string,
): Promise<MyShare> {
  const made = await COLLECTIONS[kind].save(content, title);
  const mine = {
    id: made.id,
    token: made.token,
    title: made.title,
    gameId,
    updated: made.updated,
  };
  remember(kind, mine);
  return mine;
}

/** Changes something shared from here; anyone with its link gets the new version */
export async function reshare(
  kind: ShareKind,
  mine: MyShare,
  content: string,
  gameId: string,
  title?: string,
): Promise<MyShare> {
  try {
    const updated = await COLLECTIONS[kind].update(
      mine.id,
      mine.token,
      content,
      title,
    );
    const next = {
      ...mine,
      title: updated.title,
      gameId,
      updated: updated.updated,
    };
    remember(kind, next);
    return next;
  } catch (e) {
    if (e instanceof NotShared) {
      forget(kind, mine.id);
    }
    throw e;
  }
}

/** Takes down something shared from here: its link stops working */
export async function unshare(kind: ShareKind, mine: MyShare) {
  try {
    await COLLECTIONS[kind].remove(mine.id, mine.token);
  } catch (e) {
    // already gone is as good as taken down
    if (!(e instanceof NotShared)) {
      throw e;
    }
  }
  forget(kind, mine.id);
}

/** Loads the current version of something shared from here */
export async function loadMine(kind: ShareKind, mine: MyShare) {
  try {
    return await COLLECTIONS[kind].load(mine.id);
  } catch (e) {
    if (e instanceof NotShared) {
      forget(kind, mine.id);
    }
    throw e;
  }
}

export function linkTo(kind: ShareKind, id: string) {
  return COLLECTIONS[kind].link(id);
}
