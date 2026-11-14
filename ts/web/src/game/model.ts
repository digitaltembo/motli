import {
  coordsAt,
  formatPosition,
  fromNd,
  handledEvent,
  indexAt,
  ndNotation,
  shape,
  State,
  TileSet,
} from "@motli/core";

/**
 * How a game is played with a pointer, on top of typing (which always works):
 * - place: drag tiles from your rack onto the board, then play them
 * - spell: tap or swipe across tiles to spell a word, then enter it
 * - select: press on a word's first letter and release on its last (word search)
 */
export type Mode = "place" | "spell" | "select";

export function modeOf(game?: string): Mode {
  switch (game) {
    case "scrabble":
    case "nd-scrabble":
    case "bananagrams":
      return "place";
    case "word-search":
      return "select";
    default:
      return "spell";
  }
}

/** The tile sets to show, sorted by the part they play on the table */
export type Tableau = {
  /** Grids that tiles are placed on or found in */
  boards: TileSet[];
  /** Tiles to play from or tap: racks, hands, keyboards, pools, the boggle tray */
  racks: TileSet[];
  /** Words made of tiles that belong to players (anagrams), grouped by owner */
  words: { owner?: number; sets: TileSet[] }[];
  /** Lists of whole words (word search's words to find) */
  lists: TileSet[];
  /** Sets only shown as a count, like the bag */
  counts: { title: string; count: number }[];
};

/** Whether the set's tiles are laid out on a grid of cells */
export function isGrid(set: TileSet) {
  const d = set.display ?? {};
  return set.dimensions.length > 0 && !d.hideEmpty && !d.sorted;
}

/** Whether the viewer may see the set; private sets only show to their owner */
export function visibleTo(set: TileSet, viewer?: number) {
  return !set.display?.private || set.owner == null || set.owner === viewer;
}

export function tableau(s: State, viewer?: number): Tableau {
  const t: Tableau = {
    boards: [],
    racks: [],
    words: [],
    lists: [],
    counts: [],
  };
  const owned = new Map<number | undefined, TileSet[]>();
  for (const set of s.tileSets) {
    const d = set.display ?? {};
    if (!d.style || d.style === "hidden" || !visibleTo(set, viewer)) {
      continue;
    }
    if (d.countOnly) {
      t.counts.push({ title: d.title ?? set.name, count: set.filledCount });
    } else if (d.leftAlign) {
      t.lists.push(set);
    } else if (d.style === "playArea" && isGrid(set)) {
      t.boards.push(set);
    } else if (d.style === "playArea") {
      owned.set(set.owner, [...(owned.get(set.owner) ?? []), set]);
    } else {
      t.racks.push(set);
    }
  }
  t.words = [...owned.entries()].map(([owner, sets]) => ({ owner, sets }));
  return t;
}

/** A tile placed on a board but not yet played */
export type Pending = {
  board: string;
  cell: number;
  /** The rack tile it came from */
  rack: string;
  index: number;
  /** That tile's id, to follow it if the rack is rearranged (e.g. shuffled) */
  tile?: string;
};

/** The letter a tile spells */
export function letterOf(set: TileSet | undefined, index: number) {
  return set?.tiles[index]?.values[0] ?? "";
}

/** How a placement on a board is written, e.g. "8h" (2d) or "4,4,4x" (more dimensions) */
export function formatPlacement(board: TileSet, start: number[], axis: number) {
  const sizes = shape(board);
  return sizes.length === 2
    ? formatPosition(fromNd({ start, axis }))
    : ndNotation(sizes.length).format({ start, axis });
}

/** How a single cell is written in word search ("3c": row 3, column c) */
export function formatCell(board: TileSet, cell: number) {
  return formatPlacement(board, coordsAt(board, cell), 0);
}

export type PlacementResult = { input: string } | { error: string };

/**
 * The command that plays the pending tiles: "<word> <position>", spelling the whole run of
 * tiles they form along one line, including tiles already on the board
 */
export function placementCommand(
  s: State,
  pending: Pending[],
): PlacementResult {
  if (pending.length === 0) {
    return { error: "Drag tiles onto the board first." };
  }
  const boardName = pending[0].board;
  const board = s.tileSets.find((set) => set.name === boardName);
  if (board == null || pending.some((p) => p.board !== boardName)) {
    return { error: "Tiles must all go on the same board." };
  }
  const letterAt = new Map<number, string>();
  for (const p of pending) {
    const rack = s.tileSets.find((set) => set.name === p.rack);
    letterAt.set(p.cell, letterOf(rack, p.index));
  }
  const filled = (coords: number[]) => {
    const index = indexAt(board, coords);
    return index >= 0 && (letterAt.has(index) || !board.tiles[index].empty);
  };
  const letter = (coords: number[]) => {
    const index = indexAt(board, coords);
    return letterAt.get(index) ?? board.tiles[index].values[0];
  };

  const placed = pending.map((p) => coordsAt(board, p.cell));
  const sizes = shape(board);
  // the axis the tiles run along: the one coordinate that varies between them
  let axis: number;
  if (placed.length > 1) {
    const varying = sizes
      .map((_, a) => a)
      .filter((a) => placed.some((c) => c[a] !== placed[0][a]));
    if (varying.length !== 1) {
      return { error: "Tiles must all be in one line." };
    }
    axis = varying[0];
  } else {
    // a single tile: along whichever axis it joins tiles already there (across first)
    const [c] = placed;
    const neighbor = (a: number, d: number) =>
      filled(c.map((v, i) => (i === a ? v + d : v)));
    axis =
      sizes.map((_, a) => a).find((a) => neighbor(a, -1) || neighbor(a, 1)) ??
      0;
  }

  const along = (c: number[], v: number) =>
    c.map((x, i) => (i === axis ? v : x));
  const base = placed[0];
  let lo = Math.min(...placed.map((c) => c[axis]));
  let hi = Math.max(...placed.map((c) => c[axis]));
  for (let v = lo; v <= hi; v++) {
    if (!filled(along(base, v))) {
      return { error: "There's a gap between your tiles." };
    }
  }
  // take in tiles already on the board before and after
  while (lo > 0 && filled(along(base, lo - 1))) lo--;
  while (hi < sizes[axis] - 1 && filled(along(base, hi + 1))) hi++;

  let word = "";
  for (let v = lo; v <= hi; v++) {
    word += letter(along(base, v));
  }
  return { input: `${word} ${formatPlacement(board, along(base, lo), axis)}` };
}

/** Whether the game lets tiles be taken back off the board once played (bananagrams) */
export function canLift(s: State) {
  return handledEvent(s, "lift");
}

/** The command that takes a played tile back into the hand */
export function liftCommand(board: TileSet, cell: number) {
  return `/lift ${formatPlacement(board, coordsAt(board, cell), 0)}`;
}

/** Whether input is a plain word being spelled, which is shown as tiles */
export function isSpelling(input: string) {
  return /^[a-z]+$/i.test(input);
}
