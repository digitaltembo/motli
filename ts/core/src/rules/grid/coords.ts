import { TileSet } from "../../TileSet";

export type Direction = "across" | "down";

export type GridPosition = {
  row: number;
  col: number;
  direction: Direction;
};

const A = "a".charCodeAt(0);

/**
 * Parses a position in standard notation. A number followed by a letter means
 * the word goes across (e.g. "8h" is row 8, column h, across), while a letter followed by
 * a number means it goes down (e.g. "h8" is column h, row 8, down). Rows are 1-indexed
 * @returns zero-indexed position, or null if the notation is invalid
 */
export function parsePosition(notation: string): GridPosition | null {
  const lower = notation?.toLowerCase() ?? "";
  const across = /^(\d+)([a-z])$/.exec(lower);
  if (across) {
    return {
      row: parseInt(across[1], 10) - 1,
      col: across[2].charCodeAt(0) - A,
      direction: "across",
    };
  }
  const down = /^([a-z])(\d+)$/.exec(lower);
  if (down) {
    return {
      row: parseInt(down[2], 10) - 1,
      col: down[1].charCodeAt(0) - A,
      direction: "down",
    };
  }
  return null;
}

export function formatPosition({ row, col, direction }: GridPosition) {
  const letter = String.fromCharCode(A + col);
  return direction === "across" ? `${row + 1}${letter}` : `${letter}${row + 1}`;
}

export function columnLabel(col: number) {
  return String.fromCharCode(A + col);
}

export function step(direction: Direction): [dRow: number, dCol: number] {
  return direction === "across" ? [0, 1] : [1, 0];
}

export function perpendicular(direction: Direction): Direction {
  return direction === "across" ? "down" : "across";
}

/**
 * A position on a board of any number of dimensions: the coordinates of the first cell
 * (one per axis, zero-indexed) and the axis along which the word runs
 */
export type NdPosition = { start: number[]; axis: number };

/** Axes are either numbers, or (for 2d boards) "across" (axis 0) and "down" (axis 1) */
export type Axis = number | Direction;
export function axisOf(axis: Axis): number {
  return typeof axis === "number" ? axis : axis === "across" ? 0 : 1;
}

export function toNd({ row, col, direction }: GridPosition): NdPosition {
  return { start: [col, row], axis: axisOf(direction) };
}

export function fromNd({ start, axis }: NdPosition): GridPosition {
  return {
    col: start[0],
    row: start[1],
    direction: axis === 0 ? "across" : "down",
  };
}

/**
 * Size of the board along each axis. 2d boards conventionally only store their width as
 * `dimensions`, with the height implied by the number of tiles
 */
export function shape(board: TileSet): number[] {
  return board.dimensions.length > 1
    ? board.dimensions
    : [board.width, board.height];
}

/** Coordinates of an index, one per axis (axis 0 varies fastest) */
export function coordsAt(board: TileSet, index: number): number[] {
  const coords: number[] = [];
  for (const size of shape(board)) {
    coords.push(index % size);
    index = Math.floor(index / size);
  }
  return coords;
}

/** Index of the coordinates, or -1 if they're out of bounds */
export function indexAt(board: TileSet, coords: number[]): number {
  const sizes = shape(board);
  if (coords.length !== sizes.length) {
    return -1;
  }
  let index = 0;
  let stride = 1;
  for (let i = 0; i < sizes.length; i++) {
    if (coords[i] < 0 || coords[i] >= sizes[i]) {
      return -1;
    }
    index += coords[i] * stride;
    stride *= sizes[i];
  }
  return index < board.tiles.length ? index : -1;
}

/**
 * A line words can run along: the step along each axis from one letter to the next. The
 * axes themselves are lines (e.g. [1, 0] across and [0, 1] down on a 2d board), and so are
 * diagonals (e.g. [1, 1], diagonally down)
 */
export type Line = number[];

/** The lines along each axis of a board with the given number of dimensions */
export function axisLines(dimensions: number): Line[] {
  return Array.from({ length: dimensions }, (_, axis) =>
    Array.from({ length: dimensions }, (_, i) => (i === axis ? 1 : 0)),
  );
}

/** Lines on a 2d board, by name. Coordinates are [column, row] */
export const LINES_2D = {
  across: [1, 0],
  down: [0, 1],
  "diagonal-down": [1, 1],
  "diagonal-up": [1, -1],
} as const satisfies Record<string, Line>;
export type LineName = keyof typeof LINES_2D;

function lineOf(board: TileSet, axis: Axis | Line): Line {
  return Array.isArray(axis)
    ? axis
    : axisLines(shape(board).length)[axisOf(axis)];
}

/** The lines a board's words run along, defaulting to its axes */
function linesOf(board: TileSet, lines?: Line[]) {
  return lines ?? axisLines(shape(board).length);
}

/** Index `delta` cells from the index along the axis (or line), or -1 if that's off the board */
export function offset(
  board: TileSet,
  index: number,
  axis: Axis | Line,
  delta: number,
): number {
  const line = lineOf(board, axis);
  return indexAt(
    board,
    coordsAt(board, index).map((c, i) => c + (line[i] ?? 0) * delta),
  );
}

/**
 * Indices of the cells a word of the given length would cover, or null if it runs off the
 * board. The position's axis numbers one of the lines, which are the board's axes by default
 */
export function cellsOf(
  board: TileSet,
  { start, axis }: NdPosition,
  length: number,
  lines?: Line[],
): number[] | null {
  const line = linesOf(board, lines)[axis];
  if (line == null) {
    return null;
  }
  const cells: number[] = [];
  for (let i = 0; i < length; i++) {
    const index = indexAt(
      board,
      start.map((c, a) => c + (line[a] ?? 0) * i),
    );
    if (index < 0) {
      return null;
    }
    cells.push(index);
  }
  return cells;
}

/**
 * Indices of a cell's neighbors along the lines (by default orthogonal: 2 per axis) that
 * are within the board
 */
export function neighbors(
  board: TileSet,
  index: number,
  lines?: Line[],
): number[] {
  const out: number[] = [];
  for (const line of linesOf(board, lines)) {
    for (const delta of [-1, 1]) {
      const n = offset(board, index, line, delta);
      if (n >= 0) {
        out.push(n);
      }
    }
  }
  return out;
}

/**
 * The contiguous run of non-empty tiles passing through the index along the axis (or line)
 * @returns ordered indices of the run (empty if the index itself is empty)
 */
export function runThrough(
  board: TileSet,
  index: number,
  axis: Axis | Line,
): number[] {
  if (board.tiles[index]?.empty !== false) {
    return [];
  }
  const line = lineOf(board, axis);
  let first = index;
  for (
    let prev = offset(board, first, line, -1);
    prev >= 0 && !board.tiles[prev].empty;
    prev = offset(board, first, line, -1)
  ) {
    first = prev;
  }
  const run: number[] = [];
  for (
    let i = first;
    i >= 0 && !board.tiles[i].empty;
    i = offset(board, i, line, 1)
  ) {
    run.push(i);
  }
  return run;
}

/** Spells out the word in the given indices of the board */
export function spell(board: TileSet, indices: number[]) {
  return indices.map((i) => board.tiles[i].values[0] ?? "").join("");
}

/** Every run of 2 or more non-empty tiles on the board, along every line (by default, axis) */
export function allRuns(board: TileSet, lines?: Line[]): number[][] {
  const runs: number[][] = [];
  for (const line of linesOf(board, lines)) {
    board.tiles.forEach((tile, index) => {
      if (tile.empty) {
        return;
      }
      // only start runs at their first tile
      const prev = offset(board, index, line, -1);
      if (prev >= 0 && !board.tiles[prev].empty) {
        return;
      }
      const run = runThrough(board, index, line);
      if (run.length > 1) {
        runs.push(run);
      }
    });
  }
  return runs;
}

/** Whether the difference between two cells' coordinates is a positive multiple of the line */
function along(line: Line, diff: number[]) {
  const i = line.findIndex((l) => l !== 0);
  const k = i < 0 ? 0 : diff[i] / line[i];
  return k > 0 && diff.every((d, a) => d === (line[a] ?? 0) * k);
}

/**
 * The words formed by the provided (newly placed) indices: the run along the line
 * they were placed in, and every run along the other lines (by default, axes) through
 * each of them
 * @returns runs of length 2 or more, each as an ordered list of indices
 */
export function runsFormedBy(
  board: TileSet,
  placed: number[],
  lines?: Line[],
): number[][] {
  if (placed.length === 0) {
    return [];
  }
  const all = linesOf(board, lines);
  let main = 0;
  if (placed.length > 1) {
    const first = coordsAt(board, placed[0]);
    const diff = coordsAt(board, placed[1]).map((c, i) => c - first[i]);
    main = Math.max(
      0,
      all.findIndex((line) => along(line, diff)),
    );
  } else {
    // a single tile could form a word along any line
    const formed = all.findIndex(
      (line) => runThrough(board, placed[0], line).length > 1,
    );
    main = Math.max(0, formed);
  }
  const runs: number[][] = [];
  const mainRun = runThrough(board, placed[0], all[main]);
  if (mainRun.length > 1) {
    runs.push(mainRun);
  }
  for (const i of placed) {
    all.forEach((line, l) => {
      if (l === main) {
        return;
      }
      const cross = runThrough(board, i, line);
      if (cross.length > 1) {
        runs.push(cross);
      }
    });
  }
  return runs;
}

/**
 * Whether all non-empty tiles on the board are connected along the lines (by default,
 * orthogonally)
 */
export function isConnected(board: TileSet, lines?: Line[]) {
  const filled = board.tiles.flatMap((t, i) => (t.empty ? [] : [i]));
  if (filled.length === 0) {
    return true;
  }
  const seen = new Set<number>([filled[0]]);
  const queue = [filled[0]];
  while (queue.length > 0) {
    const i = queue.pop() as number;
    for (const n of neighbors(board, i, lines)) {
      if (!seen.has(n) && !board.tiles[n].empty) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen.size === filled.length;
}

/** Indices of the neighbors of a cell, diagonals included, that are within the board (up to 8 on a 2d board, 26 on a cube...) */
export function neighbors8(board: TileSet, index: number): number[] {
  const at = coordsAt(board, index);
  const out: number[] = [];
  // every step of -1, 0 or 1 along each axis, but staying put
  const steps = 3 ** at.length;
  for (let step = 0; step < steps; step++) {
    let rest = step;
    const coords = at.map((c) => {
      const d = (rest % 3) - 1;
      rest = Math.floor(rest / 3);
      return c + d;
    });
    if (coords.every((c, i) => c === at[i])) {
      continue;
    }
    const i = indexAt(board, coords);
    if (i >= 0) {
      out.push(i);
    }
  }
  return out;
}

export type PathOpts = {
  /** Whether diagonal neighbors are adjacent (default true) */
  diagonals: boolean;
  /** Whether a tile can be used more than once in a word (though never twice in a row) */
  reuse: boolean;
};

/**
 * Finds a path of adjacent (by default including diagonally) tiles spelling the word, by
 * default without reusing a tile. Tiles may have multi-letter values (e.g. "qu")
 * @returns ordered indices of the path, or null if the word can't be traced
 */
export function findPath(
  board: TileSet,
  word: string,
  opts: Partial<PathOpts> = {},
): number[] | null {
  const { diagonals = true, reuse = false } = opts;
  const adjacent = (index: number) =>
    diagonals ? neighbors8(board, index) : neighbors(board, index);
  const visit = (
    index: number,
    rest: string,
    path: number[],
  ): number[] | null => {
    const tile = board.tiles[index];
    if (tile.empty) {
      return null;
    }
    for (const value of tile.values) {
      if (!value || !rest.startsWith(value)) {
        continue;
      }
      const remaining = rest.substring(value.length);
      const nextPath = [...path, index];
      if (remaining === "") {
        return nextPath;
      }
      for (const n of adjacent(index)) {
        if (reuse || !nextPath.includes(n)) {
          const found = visit(n, remaining, nextPath);
          if (found) {
            return found;
          }
        }
      }
    }
    return null;
  };
  if (!word) {
    return null;
  }
  for (let i = 0; i < board.tiles.length; i++) {
    const found = visit(i, word, []);
    if (found) {
      return found;
    }
  }
  return null;
}
