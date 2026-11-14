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

/** Index `delta` cells from the index along the axis, or -1 if that's off the board */
export function offset(
  board: TileSet,
  index: number,
  axis: Axis,
  delta: number,
): number {
  const coords = coordsAt(board, index);
  coords[axisOf(axis)] += delta;
  return indexAt(board, coords);
}

/** Indices of the cells a word of the given length would cover, or null if it runs off the board */
export function cellsOf(
  board: TileSet,
  { start, axis }: NdPosition,
  length: number,
): number[] | null {
  const cells: number[] = [];
  for (let i = 0; i < length; i++) {
    const coords = [...start];
    coords[axis] += i;
    const index = indexAt(board, coords);
    if (index < 0) {
      return null;
    }
    cells.push(index);
  }
  return cells;
}

/** Indices of the orthogonal neighbors of a cell (2 per axis) that are within the board */
export function neighbors(board: TileSet, index: number): number[] {
  const out: number[] = [];
  for (let axis = 0; axis < shape(board).length; axis++) {
    for (const delta of [-1, 1]) {
      const n = offset(board, index, axis, delta);
      if (n >= 0) {
        out.push(n);
      }
    }
  }
  return out;
}

/**
 * The contiguous run of non-empty tiles passing through the index along the axis
 * @returns ordered indices of the run (empty if the index itself is empty)
 */
export function runThrough(
  board: TileSet,
  index: number,
  axis: Axis,
): number[] {
  if (board.tiles[index]?.empty !== false) {
    return [];
  }
  let first = index;
  for (
    let prev = offset(board, first, axis, -1);
    prev >= 0 && !board.tiles[prev].empty;
    prev = offset(board, first, axis, -1)
  ) {
    first = prev;
  }
  const run: number[] = [];
  for (
    let i = first;
    i >= 0 && !board.tiles[i].empty;
    i = offset(board, i, axis, 1)
  ) {
    run.push(i);
  }
  return run;
}

/** Spells out the word in the given indices of the board */
export function spell(board: TileSet, indices: number[]) {
  return indices.map((i) => board.tiles[i].values[0] ?? "").join("");
}

/** Every run of 2 or more non-empty tiles on the board, along every axis */
export function allRuns(board: TileSet): number[][] {
  const runs: number[][] = [];
  for (let axis = 0; axis < shape(board).length; axis++) {
    board.tiles.forEach((tile, index) => {
      if (tile.empty) {
        return;
      }
      // only start runs at their first tile
      const prev = offset(board, index, axis, -1);
      if (prev >= 0 && !board.tiles[prev].empty) {
        return;
      }
      const run = runThrough(board, index, axis);
      if (run.length > 1) {
        runs.push(run);
      }
    });
  }
  return runs;
}

/**
 * The words formed by the provided (newly placed) indices: the run along the line
 * they were placed in, and every run along the other axes through each of them
 * @returns runs of length 2 or more, each as an ordered list of indices
 */
export function runsFormedBy(board: TileSet, placed: number[]): number[][] {
  if (placed.length === 0) {
    return [];
  }
  const axes = shape(board).length;
  const first = coordsAt(board, placed[0]);
  let main: number;
  if (placed.length > 1) {
    // the axis the placed tiles vary along
    const second = coordsAt(board, placed[1]);
    main = first.findIndex((c, i) => c !== second[i]);
  } else {
    // a single tile could form a word along any axis
    main = 0;
    for (let axis = 0; axis < axes; axis++) {
      if (runThrough(board, placed[0], axis).length > 1) {
        main = axis;
        break;
      }
    }
  }

  const runs: number[][] = [];
  const mainRun = runThrough(board, placed[0], main);
  if (mainRun.length > 1) {
    runs.push(mainRun);
  }
  for (const i of placed) {
    for (let axis = 0; axis < axes; axis++) {
      if (axis === main) {
        continue;
      }
      const cross = runThrough(board, i, axis);
      if (cross.length > 1) {
        runs.push(cross);
      }
    }
  }
  return runs;
}

/** Whether all non-empty tiles on the board are orthogonally connected */
export function isConnected(board: TileSet) {
  const filled = board.tiles.flatMap((t, i) => (t.empty ? [] : [i]));
  if (filled.length === 0) {
    return true;
  }
  const seen = new Set<number>([filled[0]]);
  const queue = [filled[0]];
  while (queue.length > 0) {
    const i = queue.pop() as number;
    for (const n of neighbors(board, i)) {
      if (!seen.has(n) && !board.tiles[n].empty) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return seen.size === filled.length;
}

/** Indices of the up to 8 neighbors (including diagonals) of a cell that are within the board */
export function neighbors8(board: TileSet, index: number): number[] {
  const [row, col] = board.coordsOf(index);
  const out: number[] = [];
  for (let dRow = -1; dRow <= 1; dRow++) {
    for (let dCol = -1; dCol <= 1; dCol++) {
      if (dRow === 0 && dCol === 0) {
        continue;
      }
      const i = board.indexOf(row + dRow, col + dCol);
      if (i >= 0) {
        out.push(i);
      }
    }
  }
  return out;
}

/**
 * Finds a path of adjacent (including diagonally) tiles spelling the word, without
 * reusing a tile. Tiles may have multi-letter values (e.g. "qu")
 * @returns ordered indices of the path, or null if the word can't be traced
 */
export function findPath(board: TileSet, word: string): number[] | null {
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
      for (const n of neighbors8(board, index)) {
        if (!nextPath.includes(n)) {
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
