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
  /** Cells per axis (x, y, z); a fourth axis repeats the cube along x */
  sizes: number[];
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
export function volumeLayout(board: TileSet): VolumeLayout {
  const sizes = shape(board);
  const [w, h, d] = sizes;
  const blocks = sizes[3] ?? 1;
  const blockWidth = w * SPACING + SPACING;
  const offset = new Vector3(
    ((w - 1) * SPACING + (blocks - 1) * blockWidth) / 2,
    ((h - 1) * SPACING) / 2,
    ((d - 1) * SPACING) / 2,
  );
  const at = (c: number[]) =>
    new Vector3(
      c[0] * SPACING + (c[3] ?? 0) * blockWidth - offset.x,
      offset.y - c[1] * SPACING,
      offset.z - c[2] * SPACING,
    );
  const cells = board.tiles.map((_, index) => {
    const coords = coordsAt(board, index);
    return { index, coords, position: at(coords) };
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
      labels.push({ text: `${i + 1}`, position: at(c) });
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
  return { cells, sizes, radius, axes };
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
