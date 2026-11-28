import { GameUi, neighbors, neighbors8, State, TileSet } from "@motli/core";

/** A tile in one of the sets on the table */
export type TileRef = { set: string; index: number };

/**
 * A piece of the word being spelled: one letter typed, or one tile tapped. A tile may
 * spell more than one letter (wordsnake's "qu"), so typing "q" then "u" grows one segment
 */
export type Segment = {
  text: string;
  tile?: TileRef;
  /** Tapped rather than typed, so the tile was chosen by the player and stays put */
  tapped?: boolean;
};

export const refKey = (r: TileRef) => `${r.set}:${r.index}`;

export const inputOf = (segments: Segment[]) =>
  segments.map((s) => s.text).join("");

/**
 * Whether each tile can only be used once in a word, so that tiles in the word are marked
 * and tapping one again takes it back out. WordGuess's keyboard and the MixWords letters
 * can be used any number of times
 */
export function singleUse(s: State) {
  return s.info?.ui.singleUse ?? false;
}

/** Tiles next to a tile, for games where words are traced through adjacent tiles */
function adjacent(board: TileSet, index: number, trace: GameUi["trace"]) {
  return trace?.diagonals === false
    ? neighbors(board, index)
    : neighbors8(board, index);
}

const valueOf = (s: State, ref: TileRef) => {
  const tile = s.tileSets.find((set) => set.name === ref.set)?.tiles[ref.index];
  return tile && !tile.empty ? tile.values[0] : undefined;
};

const usedIn = (segments: Segment[]) =>
  new Set(segments.flatMap((seg) => (seg.tile ? [refKey(seg.tile)] : [])));

/**
 * The tile a typed letter most likely means: an unused tile showing it (in wordsnake, next to
 * the previous tile if possible), so typing marks tiles just like tapping them
 */
function pickTile(
  s: State,
  sources: TileSet[],
  letter: string,
  segments: Segment[],
): TileRef | undefined {
  const used = usedIn(segments);
  const candidates = sources.flatMap((set) =>
    set.tiles.flatMap((tile, index) =>
      !tile.empty &&
      tile.values[0].startsWith(letter) &&
      !used.has(refKey({ set: set.name, index }))
        ? [{ set: set.name, index, exact: tile.values[0] === letter }]
        : [],
    ),
  );
  if (candidates.length === 0) {
    return undefined;
  }
  const last = [...segments].reverse().find((seg) => seg.tile)?.tile;
  const lastSet = last && sources.find((set) => set.name === last.set);
  const near =
    s.info?.ui.trace && last && lastSet
      ? new Set(adjacent(lastSet, last.index, s.info.ui.trace))
      : undefined;
  const score = (c: (typeof candidates)[number]) =>
    (near && c.set === last?.set && near.has(c.index) ? 2 : 0) +
    (c.exact ? 1 : 0);
  const best = candidates.reduce((a, b) => (score(b) > score(a) ? b : a));
  return { set: best.set, index: best.index };
}

/** Adds typed text, a letter at a time, marking the tiles it uses in single use games */
export function typeText(
  s: State,
  sources: TileSet[],
  segments: Segment[],
  text: string,
): Segment[] {
  const marking = singleUse(s);
  let out = segments;
  for (const ch of text) {
    // chat messages are just text, not spelled with tiles
    if (/^\/(m|message)(:|\s)/.test(inputOf(out))) {
      out = [...out, { text: ch }];
      continue;
    }
    const last = out[out.length - 1];
    const lastValue = last?.tile && valueOf(s, last.tile);
    // the rest of a multi-letter tile ("u" after the "q" of "qu")
    if (
      lastValue &&
      last.text.length < lastValue.length &&
      lastValue.startsWith(last.text + ch.toLowerCase())
    ) {
      out = [...out.slice(0, -1), { ...last, text: last.text + ch }];
      continue;
    }
    const isLetter = /^[a-z]$/i.test(ch);
    const tile =
      marking && isLetter
        ? pickTile(s, sources, ch.toLowerCase(), out)
        : undefined;
    out = [...out, tile ? { text: ch, tile } : { text: ch }];
  }
  const trace = s.info?.ui.trace;
  if (trace && sources[0] && /^[a-z]+$/i.test(inputOf(out))) {
    return tracePath(sources[0], out, trace) ?? out;
  }
  return out;
}

/**
 * WordSnake words are paths of adjacent tiles, so the tiles marked for a typed word come from
 * a path spelling all of it, keeping the tiles that were tapped. Undefined if there's none
 */
export function tracePath(
  board: TileSet,
  segments: Segment[],
  trace: GameUi["trace"] = { diagonals: true, reuse: false },
): Segment[] | undefined {
  const text = inputOf(segments).toLowerCase();
  // where tapped tiles start in the text, which the path must go through
  const fixed = new Map<number, number>();
  let offset = 0;
  for (const seg of segments) {
    if (seg.tapped && seg.tile) {
      fixed.set(offset, seg.tile.index);
    }
    offset += seg.text.length;
  }
  const path: { index: number; text: string }[] = [];
  const used = new Set<number>();
  const search = (pos: number, prev?: number): boolean => {
    if (pos >= text.length) {
      return true;
    }
    const options =
      prev == null
        ? board.tiles.map((_, i) => i)
        : adjacent(board, prev, trace);
    for (const index of options) {
      const tile = board.tiles[index];
      if (tile.empty || (!trace?.reuse && used.has(index))) continue;
      if (fixed.has(pos) && fixed.get(pos) !== index) continue;
      const value = tile.values[0];
      const rest = text.slice(pos);
      // the whole tile, or the start of one at the end of the text (the "q" of "qu")
      const length = rest.startsWith(value)
        ? value.length
        : value.startsWith(rest)
          ? rest.length
          : 0;
      if (length === 0) continue;
      used.add(index);
      path.push({ index, text: text.slice(pos, pos + length) });
      if (search(pos + length, index)) {
        return true;
      }
      path.pop();
      used.delete(index);
    }
    return false;
  };
  if (!search(0)) {
    return undefined;
  }
  const tappedAt = new Set(fixed.values());
  return path.map(({ index, text }) => ({
    text,
    tile: { set: board.name, index },
    ...(tappedAt.has(index) ? { tapped: true } : {}),
  }));
}

/**
 * Tapping a tile adds its letters to the word. In single use games, tapping a tile that's
 * already in the word takes it back out instead
 */
export function tapTile(
  s: State,
  segments: Segment[],
  ref: TileRef,
): Segment[] {
  const value = valueOf(s, ref);
  if (value == null) {
    return segments;
  }
  if (!singleUse(s)) {
    return [...segments, { text: value }];
  }
  const at = segments.findIndex(
    (seg) => seg.tile && refKey(seg.tile) === refKey(ref),
  );
  if (at >= 0) {
    return removeSegment(segments, at);
  }
  return [...segments, { text: value, tile: ref, tapped: true }];
}

/** Whether a tile is already in the word (for swiping, which only ever adds) */
export function isUsed(segments: Segment[], ref: TileRef) {
  return usedIn(segments).has(refKey(ref));
}

export function removeSegment(segments: Segment[], at: number): Segment[] {
  return segments.filter((_, i) => i !== at);
}

/** Deletes the last letter, and its tile once none of it is left */
export function backspace(segments: Segment[]): Segment[] {
  const last = segments[segments.length - 1];
  if (last == null) {
    return segments;
  }
  return last.text.length > 1
    ? [...segments.slice(0, -1), { ...last, text: last.text.slice(0, -1) }]
    : segments.slice(0, -1);
}
