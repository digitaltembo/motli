import { Tile, TileSet } from "../../TileSet";
import { Notation } from "../../rules/grid/placeWord";

/** Standard premium squares: one eighth of the board, from a corner to the center */
const STANDARD_CORNER = [
  [4, 0, 0, 0, 1, 0, 0, 4],
  [0, 0, 2, 0, 0, 0, 3],
  [0, 1, 0, 0, 0, 3],
  [1, 0, 0, 0, 3],
  [0, 0, 0, 3],
  [0, 0, 2],
  [0, 1],
  [3],
];

/** The Words With Friends-style alternate layout */
const ALTERNATE_CORNER = [
  [0, 2, 0, 0, 4, 0, 0, 0],
  [0, 0, 3, 0, 0, 1, 0],
  [0, 0, 0, 1, 0, 0],
  [3, 0, 0, 0, 2],
  [0, 1, 0, 0],
  [0, 0, 2],
  [0, 0],
  [0],
];

/** Bonus kinds, stored as the first color of board cells (and shown as bonus tones 1 to 4) */
export const PREMIUM_KIND = {
  doubleLetter: 1,
  tripleLetter: 2,
  doubleWord: 3,
  tripleWord: 4,
} as const;

/** Mirrors one eighth of a square board (from a corner to the center) to fill all of it */
function octalSymmetry(corner: number[][]): number[] {
  const r = corner.length;
  const d = r * 2 - 1;
  const kinds: number[] = Array.from({ length: d * d }, () => 0);
  // map x <- [-R + 1, R - 1], y <- [-R + 1, R - 1] to index within the board
  const index = (x: number, y: number) => x + r - 1 + (y + r - 1) * d;
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < r; x++) {
      if (x <= r - y) {
        const value = corner[y][x];
        if (value > 0) {
          const reflected = [
            [x, y - r + 1],
            [r - y - 1, -x],
            [r - y - 1, x],
            [x, r - y - 1],
            [-x, r - y - 1],
            [y - r + 1, x],
            [y - r + 1, -x],
            [-x, y - r + 1],
          ] as const;
          for (const [i, j] of reflected) {
            kinds[index(i, j)] = value;
          }
        }
      }
    }
  }
  return kinds;
}

/** Axis names for boards of more than 2 dimensions */
export const ND_AXES = "xyzwvutsrq";

/**
 * Notation for boards of any number of dimensions: 1-indexed coordinates of the first
 * cell, one per axis, followed by the axis the word runs along, e.g. "4,4,4x"
 */
export function ndNotation(dimensions: number): Notation {
  return {
    parse: (notation) => {
      const match = /^(\d+(?:,\d+)*)([a-z])$/.exec(notation);
      if (match == null) {
        return null;
      }
      const start = match[1].split(",").map((c) => parseInt(c, 10) - 1);
      const axis = ND_AXES.indexOf(match[2]);
      if (start.length !== dimensions || axis < 0 || axis >= dimensions) {
        return null;
      }
      return { start, axis };
    },
    format: ({ start, axis }) =>
      `${start.map((c) => c + 1).join(",")}${ND_AXES[axis]}`,
    axisName: (axis) => ND_AXES[axis],
  };
}

function checkSize(dimensions: number, size: number) {
  if (size < 3 || size % 2 === 0) {
    throw new Error("Board size must be odd and at least 3");
  }
  if (dimensions < 2 || dimensions > ND_AXES.length) {
    throw new Error(`Boards must have 2 to ${ND_AXES.length} dimensions`);
  }
  if (size ** dimensions > 200_000) {
    throw new Error(`A ${size}^${dimensions} board is too big`);
  }
}

/**
 * Bonus kinds for a board of any number of dimensions and (odd) size, extending the
 * standard layout: each coordinate is folded to its distance from the nearest edge and
 * scaled to the standard board's quadrant, and a cell gets the bonus of the standard
 * board at its (smallest, largest) folded coordinates, provided every other coordinate
 * equals one of those two (so that the pattern stays symmetric along every axis)
 */
function scaledStandard(dimensions: number, size: number): number[] {
  checkSize(dimensions, size);
  const standard = octalSymmetry(STANDARD_CORNER);
  const radius = (size - 1) / 2;
  return Array.from({ length: size ** dimensions }, (_, index) => {
    const folded: number[] = [];
    for (let axis = 0; axis < dimensions; axis++) {
      const c = Math.floor(index / size ** axis) % size;
      folded.push(Math.round((Math.min(c, size - 1 - c) * 7) / radius));
    }
    folded.sort((a, b) => a - b);
    const [lo, hi] = [folded[0], folded[folded.length - 1]];
    return folded.every((f) => f === lo || f === hi)
      ? standard[lo * 15 + hi]
      : 0;
  });
}

/**
 * Reads a layout drawn as text: one line per row, one character per cell, with "." for
 * plain cells and the symbols' bonus kinds elsewhere. Mirrored, the drawing is the top left
 * quarter of the board, up to and including the middle row and column
 */
function drawnLayout(
  picture: string,
  symbols: Record<string, number>,
  mirror: boolean,
): { size: number; kinds: number[] } {
  const rows = picture
    .split("\n")
    .map((r) => r.replace(/\s+/g, ""))
    .filter(Boolean);
  const width = rows[0]?.length ?? 0;
  if (
    width === 0 ||
    rows.length !== width ||
    rows.some((r) => r.length !== width)
  ) {
    throw new Error(
      "A board layout should be drawn as a square, one character per cell",
    );
  }
  for (const c of rows.join("")) {
    if (c !== "." && symbols[c] == null) {
      throw new Error(
        `Board layouts use "." and the bonus symbols (${Object.keys(symbols).join(" ")}), not "${c}"`,
      );
    }
  }
  const kind = (c: string) => (c === "." ? 0 : symbols[c]);
  if (!mirror) {
    return { size: width, kinds: [...rows.join("")].map(kind) };
  }
  const size = width * 2 - 1;
  const at = (i: number) => (i < width ? i : size - 1 - i);
  const kinds: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      kinds.push(kind(rows[at(y)][at(x)]));
    }
  }
  return { size, kinds };
}

export type BoardSpec = {
  name: string;
  size: number;
  dimensions: number;
  /** "standard", "alternate", "none", or a layout drawn as text */
  layout: string;
  /** Bonus kind for each symbol used in drawn layouts */
  symbols: Record<string, number>;
  /** Whether a drawn layout is a quarter of the board, to be mirrored */
  mirror: boolean;
  title: string;
  crop: boolean;
};

/** An empty board, with bonus kinds as its cells' colors */
export function makeBoard(spec: BoardSpec): TileSet {
  let { size } = spec;
  const { dimensions, layout } = spec;
  let kinds: number[];
  switch (layout) {
    case "none":
      if (dimensions > 2) {
        checkSize(dimensions, size);
      }
      kinds = Array.from({ length: size ** dimensions }, () => 0);
      break;
    case "standard":
      kinds =
        dimensions === 2 && size === 15
          ? octalSymmetry(STANDARD_CORNER)
          : scaledStandard(dimensions, size);
      break;
    case "alternate":
      if (dimensions !== 2 || size !== 15) {
        throw new Error("The alternate layout is for 15 by 15 boards");
      }
      kinds = octalSymmetry(ALTERNATE_CORNER);
      break;
    default: {
      if (dimensions !== 2) {
        throw new Error("Drawn board layouts are 2d");
      }
      ({ size, kinds } = drawnLayout(layout, spec.symbols, spec.mirror));
    }
  }
  const tiles = kinds.map((k) => {
    const t = Tile.empty();
    if (k) {
      t.colors = [k];
    }
    return t;
  });
  return new TileSet(
    spec.name,
    tiles,
    dimensions === 2 ? [size] : Array.from({ length: dimensions }, () => size),
    {
      style: "playArea",
      coordinates: true,
      crop: spec.crop || dimensions > 2,
      title: spec.title,
    },
  );
}

/** A standard gridwords-style board of any number of dimensions and (odd) size */
export function ndBoard(dimensions: number, size: number): TileSet {
  return makeBoard({
    name: "board",
    size,
    dimensions,
    layout: "standard",
    symbols: {},
    mirror: false,
    title: "board",
    crop: false,
  });
}
