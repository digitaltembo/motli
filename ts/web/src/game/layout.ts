import { coordsAt, shape, TileSet } from "@motli/core";

/** A cell of a board, at a column and row of the laid out grid */
export type GridCell = { index: number; x: number; y: number };

export type GridLayout = { cols: number; rows: number; cells: GridCell[] };

/**
 * Lays a board out as a 2d grid. Boards of 3 or 4 dimensions are shown as 2d slices side by
 * side (the third axis) and stacked (the fourth), a cell apart. Cropped boards (wordrush)
 * only show the tiles plus a margin to build on, along with any cells in `keep`
 */
export function gridLayout(
  set: TileSet,
  keep: Iterable<number> = [],
): GridLayout {
  const sizes = shape(set);
  const [w, h] = sizes;
  const position = (index: number) => {
    const c = coordsAt(set, index);
    return { x: c[0] + (c[2] ?? 0) * (w + 1), y: c[1] + (c[3] ?? 0) * (h + 1) };
  };
  const layers = [sizes[2] ?? 1, sizes[3] ?? 1];
  let cols = w * layers[0] + layers[0] - 1;
  let rows = h * layers[1] + layers[1] - 1;
  const all = set.tiles.map((_, index) => ({ index, ...position(index) }));
  if (!set.display?.crop || sizes.length > 2) {
    return { cols, rows, cells: all };
  }

  const marked = new Set(keep);
  const shown = all.filter(
    (c) => !set.tiles[c.index].empty || marked.has(c.index),
  );
  const MARGIN = 2;
  const MIN = 9;
  let [x0, x1, y0, y1] = shown.length
    ? [
        Math.min(...shown.map((c) => c.x)) - MARGIN,
        Math.max(...shown.map((c) => c.x)) + MARGIN,
        Math.min(...shown.map((c) => c.y)) - MARGIN,
        Math.max(...shown.map((c) => c.y)) + MARGIN,
      ]
    : [
        Math.floor(w / 2),
        Math.floor(w / 2),
        Math.floor(h / 2),
        Math.floor(h / 2),
      ];
  // at least a minimum size, kept within the board
  const grow = (lo: number, hi: number, size: number) => {
    while (hi - lo + 1 < Math.min(MIN, size)) {
      if (lo > 0) lo--;
      if (hi - lo + 1 < Math.min(MIN, size) && hi < size - 1) hi++;
    }
    return [Math.max(0, lo), Math.min(size - 1, hi)];
  };
  [x0, x1] = grow(x0, x1, w);
  [y0, y1] = grow(y0, y1, h);
  cols = x1 - x0 + 1;
  rows = y1 - y0 + 1;
  return {
    cols,
    rows,
    cells: all
      .filter((c) => c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1)
      .map((c) => ({ ...c, x: c.x - x0, y: c.y - y0 })),
  };
}

/** Whether a rack is laid out in rows (wordsnake's tray, wordguess's keyboard) */
export function isGridRack(set: TileSet) {
  return set.dimensions.length > 0 && set.tiles.length > set.dimensions[0];
}

/** The tiles of a rack to show, in order, keeping each one's index in the set */
export function rackTiles(set: TileSet, hidden: Set<number> = new Set()) {
  const tiles = set.tiles
    .map((tile, index) => ({ tile, index }))
    .filter(({ tile, index }) => !tile.empty && !hidden.has(index));
  if (set.display?.sorted) {
    tiles.sort((a, b) => a.tile.values[0].localeCompare(b.tile.values[0]));
  }
  return tiles;
}

/** Whether a board has more than two dimensions, so it can also be shown as a 3d volume */
export function isVolumeBoard(set: TileSet) {
  return shape(set).length > 2;
}
