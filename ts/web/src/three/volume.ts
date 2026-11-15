import { coordsAt, shape, TileSet } from "@motli/core";
import { Matrix4, Ray, Vector3 } from "three";

/** Distance between neighboring cells in a volume */
export const SPACING = 1.3;

export type VolumeCell = {
  index: number;
  coords: number[];
  position: Vector3;
};

export type VolumeLayout = {
  cells: VolumeCell[];
  /** Cells per axis (x, y, z) shown; a fourth axis repeats the cube along x */
  sizes: number[];
  /**
   * The coordinates of the first cell shown: zero, unless the board is cropped (wordrush'
   * grids), which shows only the part around its tiles
   */
  origin: number[];
  /** Radius of a sphere holding everything, so the camera can frame any rotation */
  radius: number;
  /** Where the edge labels go: per axis, a label position for each coordinate */
  axes: { axis: number; labels: { text: string; position: Vector3 }[] }[];
};

/** Whether a board has more than two dimensions, so it can be shown as a volume */
export function isVolume(board: TileSet) {
  return shape(board).length > 2;
}

/**
 * Lays out a board of 3 dimensions as a cube of cells: x across, y down (as rows are), and
 * z into the screen. A fourth dimension places further cubes side by side along x
 */
/** Cells around the tiles of a cropped board, to build on */
const MARGIN = 2;
/** The fewest cells a cropped board shows along each axis */
const MIN_CROPPED = 5;

export function volumeLayout(board: TileSet): VolumeLayout {
  const full = shape(board);
  const origin = full.map(() => 0);
  let sizes = full;
  if (board.display?.crop) {
    const filled = board.tiles.flatMap((tile, i) =>
      tile.empty ? [] : [coordsAt(board, i)],
    );
    sizes = full.map((size, axis) => {
      const values = filled.map((c) => c[axis]);
      const mid = Math.floor(size / 2);
      let lo = Math.max(
        0,
        (values.length ? Math.min(...values) : mid) - MARGIN,
      );
      let hi = Math.min(
        size - 1,
        (values.length ? Math.max(...values) : mid) + MARGIN,
      );
      while (hi - lo + 1 < Math.min(MIN_CROPPED, size)) {
        if (lo > 0) lo--;
        if (hi - lo + 1 < Math.min(MIN_CROPPED, size) && hi < size - 1) hi++;
      }
      origin[axis] = lo;
      return hi - lo + 1;
    });
  }
  const [w, h, d] = sizes;
  const blocks = sizes[3] ?? 1;
  const blockWidth = w * SPACING + SPACING;
  const offset = new Vector3(
    ((w - 1) * SPACING + (blocks - 1) * blockWidth) / 2,
    ((h - 1) * SPACING) / 2,
    ((d - 1) * SPACING) / 2,
  );
  // positions are from the first cell shown
  const at = (c: number[]) =>
    new Vector3(
      c[0] * SPACING + (c[3] ?? 0) * blockWidth - offset.x,
      offset.y - c[1] * SPACING,
      offset.z - c[2] * SPACING,
    );
  const shown = (coords: number[]) =>
    coords.every(
      (c, axis) => c >= origin[axis] && c < origin[axis] + sizes[axis],
    );
  const cells = board.tiles.flatMap((_, index) => {
    const coords = coordsAt(board, index);
    return shown(coords)
      ? [{ index, coords, position: at(coords.map((c, i) => c - origin[i])) }]
      : [];
  });

  // numbers along three edges of the (first) cube, one cell outside it
  const edge = (axis: number) => {
    const labels = [];
    for (let i = 0; i < sizes[axis]; i++) {
      // along the bottom front edge (x), left front edge (y), bottom left edge (z)
      const c = [-1, h, -1, 0];
      c[axis] = i;
      if (axis === 1) c[2] = -1;
      if (axis === 2) c[1] = h;
      labels.push({ text: `${i + origin[axis] + 1}`, position: at(c) });
    }
    return { axis, labels };
  };
  const axes = [0, 1, 2].map(edge);
  // everything, labels included (and the axis names a step past them), stays in frame
  const radius =
    Math.max(
      ...cells.map((c) => c.position.length()),
      ...axes.flatMap((a) => a.labels.map((l) => l.position.length())),
    ) +
    SPACING * 0.9;
  return { cells, sizes, origin, radius, axes };
}

/**
 * The cell a ray (in world space) points at, among the candidates: of the cells the ray
 * passes close to the middle of, the nearest to the viewer. Empty cells are passed as
 * candidates, so tiles in front don't get in the way of reaching cells behind them. Lining
 * up on screen, a cell in front can hide the one meant, so preferred cells (next to tiles
 * already placed, where new ones nearly always go) win over nearer ones
 */
export function pickCell(
  ray: Ray,
  cells: VolumeCell[],
  worldMatrix: Matrix4,
  candidate: (cell: VolumeCell) => boolean,
  prefer: (cell: VolumeCell) => boolean = () => false,
): VolumeCell | undefined {
  const local = ray.clone().applyMatrix4(worldMatrix.clone().invert());
  const reach = (SPACING * 0.5) ** 2;
  // the nearest preferred cell if the ray passes one, or else the nearest of any
  let best: VolumeCell | undefined;
  let bestScore = Infinity;
  const closest = new Vector3();
  for (const cell of cells) {
    if (!candidate(cell) || local.distanceSqToPoint(cell.position) > reach) {
      continue;
    }
    local.closestPointToPoint(cell.position, closest);
    const score = closest.distanceTo(local.origin) + (prefer(cell) ? 0 : 1e6);
    if (score < bestScore) {
      best = cell;
      bestScore = score;
    }
  }
  return best;
}
