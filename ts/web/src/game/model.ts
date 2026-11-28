import {
  axisLines,
  coordsAt,
  formatPosition,
  fromNd,
  handledEvent,
  indexAt,
  LineName,
  namedLines,
  ndNotation,
  notation2d,
  shape,
  State,
  TileSet,
} from "@motli/core";
import { say } from "../text";

/**
 * How a game is played with a pointer, on top of typing (which always works):
 * - place: drag tiles from your rack onto the board, then play them
 * - spell: tap or swipe across tiles to spell a word, then enter it
 * - select: drag from a word's first letter to its last, or tap them in turn (word search)
 */
export type Mode = "place" | "spell" | "select";

/** How the game is played with a pointer, as its definition says */
export function modeOf(s?: State): Mode {
  return s?.info?.ui.mode ?? "spell";
}

/** The tile sets to show, sorted by the part they play on the table */
export type Tableau = {
  /** Grids that tiles are placed on or found in */
  boards: TileSet[];
  /** Tiles to play from or tap: racks, hands, keyboards, pools, the wordsnake tray */
  racks: TileSet[];
  /** Words made of tiles that belong to players (anagrams), grouped by owner */
  words: { owner?: number; sets: TileSet[] }[];
  /** Lists of whole words (word search's words to find) */
  lists: TileSet[];
  /** Sets only shown as a count, like the bag */
  counts: { title: string; count: number }[];
  /** Sets shown beside a board, row for row, by the board's name (wordguess's marks) */
  beside: Map<string, TileSet>;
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
    beside: new Map(),
  };
  const owned = new Map<number | undefined, TileSet[]>();
  for (const set of s.tileSets) {
    const d = set.display ?? {};
    if (!d.style || d.style === "hidden" || !visibleTo(set, viewer)) {
      continue;
    }
    if (d.beside) {
      t.beside.set(d.beside, set);
    } else if (d.countOnly) {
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

/**
 * The cells from one to another along a straight line (across, down or diagonal), both
 * ends included. Undefined if they aren't in a line
 */
export function lineBetween(
  board: TileSet,
  from: number,
  to: number,
): number[] | undefined {
  const a = coordsAt(board, from);
  const b = coordsAt(board, to);
  const deltas = b.map((v, i) => v - a[i]);
  const length = Math.max(...deltas.map(Math.abs));
  if (deltas.some((d) => d !== 0 && Math.abs(d) !== length)) {
    return undefined;
  }
  const cells: number[] = [];
  for (let i = 0; i <= length; i++) {
    cells.push(
      indexAt(
        board,
        a.map((v, axis) => v + Math.sign(deltas[axis]) * i),
      ),
    );
  }
  return cells;
}

/**
 * Word search, tapping a cell: the first tap starts a word, tapping the next letter along
 * (any neighbor at first, then on along the same line) adds it, and tapping the last letter
 * again takes it back out. Tapping anywhere else starts a new word there
 * @param selection the word's first cell and, once it has more than one, its last
 */
export function tapSelection(
  board: TileSet,
  selection: number[],
  cell: number,
): number[] {
  const [start, end] = selection;
  if (start == null) {
    return [cell];
  }
  const line = end == null ? [start] : lineBetween(board, start, end)!;
  if (cell === line[line.length - 1]) {
    const back = line.slice(0, -1);
    return back.length > 1 ? [start, back[back.length - 1]] : back;
  }
  const next = lineBetween(board, start, cell);
  if (
    next &&
    next.length === line.length + 1 &&
    next[line.length - 1] === line[line.length - 1]
  ) {
    return [start, cell];
  }
  return [cell];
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
    return { error: say("place.nothingPlaced") };
  }
  const boardName = pending[0].board;
  const board = s.tileSets.find((set) => set.name === boardName);
  if (board == null || pending.some((p) => p.board !== boardName)) {
    return { error: say("place.differentBoards") };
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
  // the lines words run along: the board's axes, or the game's own (e.g. diagonals)
  const names = s.info?.ui.lines as LineName[] | undefined;
  const lines = names ? namedLines(names) : axisLines(sizes.length);
  const base = placed[0];
  const at = (line: number[], k: number) => base.map((x, i) => x + line[i] * k);
  /** How many steps along the line the coordinates are from the first tile, if they're on it */
  const stepsAlong = (line: number[], c: number[]) => {
    const i = line.findIndex((l) => l !== 0);
    const k = (c[i] - base[i]) / line[i];
    return Number.isInteger(k) && c.every((x, a) => x === base[a] + line[a] * k)
      ? k
      : undefined;
  };
  let lineIndex: number;
  if (placed.length > 1) {
    lineIndex = lines.findIndex((line) =>
      placed.every((c) => stepsAlong(line, c) != null),
    );
    if (lineIndex < 0) {
      return { error: say("place.notInLine") };
    }
  } else {
    // a single tile: along whichever line it joins tiles already there (across first)
    lineIndex = Math.max(
      0,
      lines.findIndex((line) => filled(at(line, -1)) || filled(at(line, 1))),
    );
  }
  const line = lines[lineIndex];
  const steps = placed.map((c) => stepsAlong(line, c)!);
  let lo = Math.min(...steps);
  let hi = Math.max(...steps);
  for (let k = lo; k <= hi; k++) {
    if (!filled(at(line, k))) {
      return { error: say("place.gap") };
    }
  }
  // take in tiles already on the board before and after (off the board isn't filled)
  while (filled(at(line, lo - 1))) lo--;
  while (filled(at(line, hi + 1))) hi++;

  let word = "";
  for (let k = lo; k <= hi; k++) {
    word += letter(at(line, k));
  }
  const start = at(line, lo);
  const position = names
    ? notation2d(names).format({ start, axis: lineIndex })
    : formatPlacement(board, start, lineIndex);
  return { input: `${word} ${position}` };
}

/** Whether the game lets tiles be taken back off the board once played (wordrush) */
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
