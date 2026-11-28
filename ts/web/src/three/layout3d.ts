import { columnLabel, shape, Tile, TileSet } from "@motli/core";
import { volumeLayout } from "./volume";
import { Tone, toneOf } from "../ui/palette";
import { gridLayout, isGridRack, rackTiles } from "../game/layout";
import { canLift } from "../game/model";
import { DragSource, Game } from "../game/useGame";
import { say } from "../text";

/** The size of a cell; tiles are a little smaller */
export const U = 1;

export type Cell3D = {
  key: string;
  board: string;
  index: number;
  x: number;
  z: number;
  /** How the game marked the cell, e.g. as a bonus cell */
  tone?: Tone;
  traced: boolean;
};

export type Tile3D = {
  id: string;
  tile: Tile;
  x: number;
  z: number;
  scale: number;
  /** What pressing it does */
  role: "drag" | "tap" | "swipe" | "select" | "none";
  source?: DragSource;
  set: string;
  index: number;
  pending?: boolean;
  traced?: boolean;
  selectable?: { board: string; cell: number };
  showScore: boolean;
};

export type Slab = {
  x: number;
  z: number;
  w: number;
  d: number;
  kind: "board" | "rack";
};
export type Label3D = {
  key: string;
  text: string;
  x: number;
  z: number;
  size: number;
  wide?: boolean;
};

export type Scene = {
  cells: Cell3D[];
  tiles: Tile3D[];
  slabs: Slab[];
  labels: Label3D[];
  /** The area the rack takes, where tiles dropped go back to the rack */
  rackZone?: { x0: number; x1: number; z0: number; z1: number };
  /** Boards of 3+ dimensions shown as volumes, floating over the table where they go */
  volumes: { board: TileSet; z: number; radius: number }[];
  bounds: { x0: number; x1: number; z0: number; z1: number };
};

/**
 * Lays the table out in world units, from the back (boards) to the front (racks), centered
 * on x. Everything is keyed so that a tile moving between sets (rack → board) animates
 */
export function layoutScene(
  game: Game,
  selected?: DragSource,
  asVolume: (board: TileSet) => boolean = () => false,
): Scene {
  const { state, table, mode, pending, highlight } = game;
  const scene: Scene = {
    cells: [],
    tiles: [],
    slabs: [],
    labels: [],
    volumes: [],
    bounds: { x0: 0, x1: 0, z0: 0, z1: 0 },
  };
  const lifting = canLift(state);
  const scored = state.info?.ui.tileScores ?? false;
  let z = 0;
  const pendingAt = new Map(pending.map((p) => [`${p.board}:${p.cell}`, p]));

  const layoutOf = (board: TileSet) =>
    gridLayout(
      board,
      pending.filter((p) => p.board === board.name).map((p) => p.cell),
    );
  // several flat boards (wordguess with several words) sit in rows, side by side, about
  // as much wider than deep as the view
  const BOARD_GAP = 1.4;
  // marks beside a board's rows (wordguess counting right letters), as more cells on it
  const MARKS_GAP = 0.4;
  const marksCols = (board: TileSet) => {
    const marks = table.beside.get(board.name);
    return marks ? gridLayout(marks).cols + MARKS_GAP : 0;
  };
  const flat = table.boards.some(asVolume)
    ? []
    : table.boards.map((b) => {
        const l = layoutOf(b);
        return { ...l, cols: l.cols + marksCols(b) };
      });
  const perRow =
    flat.length < 2
      ? 1
      : (() => {
          const w = Math.max(...flat.map((l) => l.cols)) * U + BOARD_GAP;
          const d = Math.max(...flat.map((l) => l.rows)) * U + BOARD_GAP;
          const misfit = (c: number) =>
            Math.abs(
              Math.log((c * w) / (Math.ceil(flat.length / c) * d) / 1.6),
            );
          return Array.from({ length: flat.length }, (_, i) => i + 1).reduce(
            (best, c) => (misfit(c) < misfit(best) ? c : best),
          );
        })();
  const slotWidth =
    perRow > 1 ? Math.max(...flat.map((l) => l.cols)) * U + BOARD_GAP : 0;

  for (const [n, board] of table.boards.entries()) {
    if (asVolume(board)) {
      const radius = volumeRadius(board);
      scene.volumes.push({ board, z: z + radius, radius });
      z += radius * 2 + 0.6;
      continue;
    }
    const layout = layoutOf(board);
    // where it goes in its row of boards
    const inRow = Math.min(perRow, table.boards.length - n + (n % perRow));
    const cx0 = ((n % perRow) - (inRow - 1) / 2) * slotWidth;
    const marks = table.beside.get(board.name);
    const cols = layout.cols + marksCols(board);
    const x0 = cx0 + (-cols * U) / 2 + U / 2;
    if (marks) {
      for (const { index, x, y } of gridLayout(marks).cells) {
        const mark = marks.tiles[index];
        const [mx, mz] = [x0 + (layout.cols + MARKS_GAP + x) * U, z + y * U];
        scene.cells.push({
          key: `${marks.name}:${index}`,
          board: marks.name,
          index,
          x: mx,
          z: mz,
          traced: false,
        });
        // a blank tile in the mark's color
        if (toneOf(mark.colors)) {
          scene.tiles.push({
            id: mark.id,
            tile: mark,
            x: mx,
            z: mz,
            scale: 1,
            role: "none",
            set: marks.name,
            index,
            showScore: false,
          });
        }
      }
    }
    const traced = {
      has: (index: number) => highlight.has(`${board.name}:${index}`),
    };
    const coordinates = board.display?.coordinates && shape(board).length === 2;
    if (coordinates) {
      const cols = new Set(layout.cells.map((c) => c.x));
      const rows = new Set(layout.cells.map((c) => c.y));
      const first = layout.cells[0];
      for (const c of layout.cells) {
        const [col, row] = [
          c.index % board.width,
          Math.floor(c.index / board.width),
        ];
        if (c.y === first.y && cols.has(c.x)) {
          scene.labels.push({
            key: `col:${board.name}:${c.x}`,
            text: columnLabel(col),
            x: x0 + c.x * U,
            z: z - 0.85 * U,
            size: 0.7,
          });
          cols.delete(c.x);
        }
        if (c.x === first.x && rows.has(c.y)) {
          scene.labels.push({
            key: `row:${board.name}:${c.y}`,
            text: `${row + 1}`,
            x: x0 - 0.85 * U,
            z: z + c.y * U,
            size: 0.7,
          });
          rows.delete(c.y);
        }
      }
    }
    scene.slabs.push({
      x: cx0,
      z: z + ((layout.rows - 1) * U) / 2,
      w: cols * U + 0.5,
      d: layout.rows * U + 0.5,
      kind: "board",
    });
    for (const { index, x, y } of layout.cells) {
      const tile = board.tiles[index];
      const cx = x0 + x * U;
      const cz = z + y * U;
      const key = `${board.name}:${index}`;
      scene.cells.push({
        key,
        board: board.name,
        index,
        x: cx,
        z: cz,
        tone: tile.empty ? toneOf(tile.colors) : undefined,
        traced: traced?.has(index) ?? false,
      });
      const p = pendingAt.get(key);
      const rack = p && state.tileSets.find((s) => s.name === p.rack);
      const pendingTile = p && rack?.tiles[p.index];
      if (pendingTile) {
        scene.tiles.push({
          id: pendingTile.id,
          tile: pendingTile,
          x: cx,
          z: cz,
          scale: 1,
          role: "drag",
          source: { kind: "pending", board: board.name, cell: index },
          set: board.name,
          index,
          pending: true,
          showScore: scored,
        });
      } else if (!tile.empty) {
        scene.tiles.push({
          id: tile.id,
          tile,
          x: cx,
          z: cz,
          scale: 1,
          role: mode === "select" ? "select" : lifting ? "drag" : "none",
          source: lifting
            ? { kind: "placed", board: board.name, cell: index }
            : undefined,
          set: board.name,
          index,
          traced: traced?.has(index),
          selectable:
            mode === "select" ? { board: board.name, cell: index } : undefined,
          showScore: scored,
        });
      }
    }
    if (n % perRow === perRow - 1 || n === table.boards.length - 1) {
      const row = flat.slice(n - (n % perRow), n + 1);
      z += Math.max(layout.rows, ...row.map((l) => l.rows)) * U + 1.4;
    }
  }

  // words made by players (anagrams), a row per player
  for (const { owner, sets } of table.words) {
    const small = 0.7;
    const width =
      sets.reduce((n, s) => n + s.tiles.length * small + 0.5, 0) - 0.5;
    let x = -width / 2 + small / 2;
    if (owner != null) {
      const name =
        state.players?.[owner]?.name ??
        say("table.player", { number: owner + 1 });
      scene.labels.push({
        key: `owner:${owner}`,
        text: name,
        x: -width / 2 + 1.5,
        z: z - 0.1,
        size: 0.55,
        wide: true,
      });
      z += 0.6;
    }
    for (const set of sets) {
      set.tiles.forEach((tile, index) => {
        scene.tiles.push({
          id: tile.id,
          tile,
          x,
          z,
          scale: small,
          role: "tap",
          traced: highlight.has(`${set.name}:${index}`),
          set: set.name,
          index,
          showScore: scored,
        });
        x += small;
      });
      x += 0.5;
    }
    z += 1.3;
  }

  // racks, in front
  const rackStart = z;
  for (const set of table.racks) {
    const hidden = new Set(
      pending.filter((p) => p.rack === set.name).map((p) => p.index),
    );
    const traced = {
      has: (index: number) => highlight.has(`${set.name}:${index}`),
    };
    const role: Tile3D["role"] =
      mode === "place" ? "drag" : state.info?.ui.trace ? "swipe" : "tap";
    const isSelected = (index: number) =>
      selected?.kind === "rack" &&
      selected.set === set.name &&
      selected.index === index;
    if (isGridRack(set)) {
      // laid out like a board: a cube as slices side by side
      const layout = gridLayout(set);
      const { cols, rows } = layout;
      const at = new Map(layout.cells.map((c) => [c.index, c]));
      const big = table.boards.length ? 0.9 : 1.25;
      const x0 = (-cols * big) / 2 + big / 2;
      scene.slabs.push({
        x: 0,
        z: z + ((rows - 1) * big) / 2,
        w: cols * big + 0.4,
        d: rows * big + 0.4,
        kind: table.boards.length ? "rack" : "board",
      });
      set.tiles.forEach((tile, index) => {
        if (tile.empty || hidden.has(index)) return;
        scene.tiles.push({
          id: tile.id,
          tile,
          x: x0 + at.get(index)!.x * big,
          z: z + at.get(index)!.y * big,
          scale: big * 0.95,
          role,
          source: { kind: "rack", set: set.name, index },
          set: set.name,
          index,
          traced: traced?.has(index),
          showScore: scored,
        });
      });
      z += rows * big + 1;
    } else {
      const tiles = rackTiles(set, hidden);
      // long hands (wordrush) wrap onto more rows
      const perRow = Math.min(11, Math.max(set.dimensions[0] ?? 0, 7));
      const rows = Math.max(1, Math.ceil(tiles.length / perRow));
      const step = 1.08 * U;
      const width = Math.min(
        Math.max(tiles.length, set.dimensions[0] ?? 0, 7),
        perRow,
      );
      scene.slabs.push({
        x: 0,
        z: z + ((rows - 1) * step) / 2 + 0.1,
        w: width * step + 0.6,
        d: rows * step + 0.4,
        kind: "rack",
      });
      tiles.forEach(({ tile, index }, i) => {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, tiles.length - row * perRow);
        scene.tiles.push({
          id: tile.id,
          tile,
          x: (-(inRow - 1) * step) / 2 + (i % perRow) * step,
          z: z + row * step + (isSelected(index) ? -0.25 : 0),
          scale: 1,
          role,
          source: { kind: "rack", set: set.name, index },
          set: set.name,
          index,
          traced: isSelected(index) || traced?.has(index),
          showScore: scored,
        });
      });
      z += rows * step + 0.9;
    }
  }
  if (table.racks.length) {
    scene.rackZone = { x0: -12, x1: 12, z0: rackStart - 0.8, z1: z + 0.5 };
  }

  const xs = [
    ...scene.volumes.flatMap((v) => [-v.radius, v.radius]),
    ...scene.slabs.map((s) => s.x - s.w / 2),
    ...scene.slabs.map((s) => s.x + s.w / 2),
    ...scene.tiles.map((t) => t.x),
  ];
  const zs = [
    // a volume floats, so it needs more room behind it to stay in view as it turns
    ...scene.volumes.flatMap((v) => [v.z - v.radius * 2.1, v.z + v.radius]),
    ...scene.slabs.map((s) => s.z - s.d / 2),
    ...scene.slabs.map((s) => s.z + s.d / 2),
    ...scene.tiles.map((t) => t.z),
  ];
  scene.bounds = {
    x0: Math.min(-3, ...xs) - 0.6,
    x1: Math.max(3, ...xs) + 0.6,
    z0: Math.min(0, ...zs) - 1,
    z1: Math.max(1, ...zs) + 0.9,
  };
  return scene;
}

/** The cell nearest a point on the table, if it's over one */
export function cellAt(scene: Scene, x: number, z: number) {
  let best: Cell3D | undefined;
  let bestDistance = 0.62 * U;
  for (const c of scene.cells) {
    const d = Math.max(Math.abs(c.x - x), Math.abs(c.z - z));
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}

const radii = new WeakMap<TileSet, number>();
function volumeRadius(board: TileSet) {
  let r = radii.get(board);
  if (r == null) {
    r = volumeLayout(board).radius;
    radii.set(board, r);
  }
  return r;
}
