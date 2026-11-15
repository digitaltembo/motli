import { Palette, Tone, toneOf } from "../ui/palette";
import { useEffect, useMemo, useRef, useState } from "react";
import { ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import {
  BackSide,
  BoxGeometry,
  Color,
  DoubleSide,
  EdgesGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Raycaster,
  SphereGeometry,
  Vector2,
} from "three";
import { neighbors, Tile, TileSet } from "@motli/core";
import { DragSource, Game } from "../game/useGame";
import { dragging, registerVolume } from "../ui/volumeRegistry";
import { cardTexture, labelTexture } from "./textures";
import { pickCell, SPACING, VolumeCell, volumeLayout } from "./volume";

/** How the volume starts out turned: enough to see that it's 3d */
const START = { yaw: -0.55, pitch: 0.38 };
const dotGeometry = new SphereGeometry(1, 10, 8);

type Props = {
  board: TileSet;
  game: Game;
  palette: Palette;
  focus?: number;
  resetKey: number;
  /** Tilts the volume to face a camera that isn't looking straight at it (the tabletop) */
  basePitch?: number;
  /** A rack tile picked up to place with a click */
  selected?: DragSource;
  onCellClick: (cell: number) => void;
  /** Pressing a pending tile, to drag it somewhere else */
  onTilePress: (
    source: DragSource,
    tile: Tile,
    e: ThreeEvent<PointerEvent>,
  ) => void;
};

/**
 * A board of 3 or more dimensions as a cube of cells that can be turned by dragging. Tiles
 * and labels are billboards, always facing the camera, so they stay readable at any angle
 */
export function VolumeBoard({
  board,
  game,
  palette,
  focus,
  resetKey,
  basePitch = 0,
  selected,
  onCellClick,
  onTilePress,
}: Props) {
  const layout = useMemo(() => volumeLayout(board), [board]);
  const group = useRef<Group>(null);
  const turn = useRef({ ...START, vYaw: 0, vPitch: 0 });
  const press = useRef<{
    x: number;
    y: number;
    moved: boolean;
    lastX: number;
    lastY: number;
  }>(null);
  const [hover, setHover] = useState<number>();
  const { camera, gl } = useThree();
  const raycaster = useMemo(() => new Raycaster(), []);

  useEffect(() => {
    turn.current = { ...START, vYaw: 0, vPitch: 0 };
  }, [resetKey]);

  const pendingAt = useMemo(
    () =>
      new Map(
        game.pending
          .filter((p) => p.board === board.name)
          .map((p) => [p.cell, p]),
      ),
    [game.pending, board.name],
  );
  // cells touching a tile on the board or a pending one, where tiles are usually dropped
  const besideTiles = useMemo(() => {
    const near = new Set<number>();
    board.tiles.forEach((tile, index) => {
      if (!tile.empty || pendingAt.has(index)) {
        for (const n of neighbors(board, index)) near.add(n);
      }
    });
    return near;
  }, [board, pendingAt]);
  const inFocus = (cell: VolumeCell) =>
    focus == null || cell.coords[2] === focus;
  const isOpen = (cell: VolumeCell) =>
    inFocus(cell) &&
    board.tiles[cell.index].empty &&
    !pendingAt.has(cell.index);

  /** The empty cell under a point on the screen */
  const pick = (clientX: number, clientY: number) => {
    const r = gl.domElement.getBoundingClientRect();
    if (
      clientX < r.left ||
      clientX > r.right ||
      clientY < r.top ||
      clientY > r.bottom ||
      group.current == null
    ) {
      return undefined;
    }
    raycaster.setFromCamera(
      new Vector2(
        ((clientX - r.left) / r.width) * 2 - 1,
        -((clientY - r.top) / r.height) * 2 + 1,
      ),
      camera,
    );
    group.current.updateWorldMatrix(true, false);
    return pickCell(
      raycaster.ray,
      layout.cells,
      group.current.matrixWorld,
      isOpen,
      (cell) => besideTiles.has(cell.index),
    );
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;

  useEffect(
    () =>
      registerVolume((x, y) => {
        const cell = pickRef.current(x, y);
        return cell ? { board: board.name, cell: cell.index } : undefined;
      }),
    [board.name],
  );

  // turning by dragging, and showing where a dragged (or picked up) tile would land
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (p) {
        const dx = e.clientX - p.lastX;
        const dy = e.clientY - p.lastY;
        p.lastX = e.clientX;
        p.lastY = e.clientY;
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) p.moved = true;
        const t = turn.current;
        t.yaw += dx * 0.008;
        t.pitch = Math.max(-1.45, Math.min(1.45, t.pitch + dy * 0.008));
        t.vYaw = dx * 0.008;
        t.vPitch = dy * 0.008;
        return;
      }
      if (dragging.active || selectedRef.current) {
        setHover(pickRef.current(e.clientX, e.clientY)?.index);
      } else {
        setHover(undefined);
      }
    };
    const up = (e: PointerEvent) => {
      const p = press.current;
      press.current = null;
      gl.domElement.style.cursor = "";
      if (p && !p.moved) {
        const cell = pickRef.current(e.clientX, e.clientY);
        if (cell) onCellClickRef.current(cell.index);
      }
      // after the drop is handled, which ends the drag
      setTimeout(() => {
        if (!dragging.active && !selectedRef.current) setHover(undefined);
      }, 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [gl]);
  const onCellClickRef = useRef(onCellClick);
  onCellClickRef.current = onCellClick;

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    const t = turn.current;
    if (!press.current) {
      // a little momentum after letting go
      t.yaw += t.vYaw;
      t.pitch = Math.max(-1.45, Math.min(1.45, t.pitch + t.vPitch));
      const decay = Math.exp(-dt * 5);
      t.vYaw *= decay;
      t.vPitch *= decay;
    }
    g.rotation.set(t.pitch + basePitch, t.yaw, 0, "XYZ");
  });

  /** A tile's colors, if the game marked it */
  const swatch = (tile: Tile) => {
    const tone = toneOf(tile.colors);
    return tone && palette.tones[tone];
  };

  // dots marking empty cells: bonus cells bigger, in their tone; out of focus ones faint
  const dots = useMemo(() => {
    const solid: { cell: VolumeCell; tone?: Tone }[] = [];
    const faint: { cell: VolumeCell; tone?: Tone }[] = [];
    for (const cell of layout.cells) {
      const tile = board.tiles[cell.index];
      if (!tile.empty || pendingAt.has(cell.index)) continue;
      (inFocus(cell) ? solid : faint).push({
        cell,
        tone: toneOf(tile.colors),
      });
    }
    return { solid, faint };
  }, [layout, board, pendingAt, focus]);

  const boxes = useMemo(() => {
    const [w, h, d] = layout.sizes;
    const blocks = layout.sizes[3] ?? 1;
    const geometry = new EdgesGeometry(
      new BoxGeometry(w * SPACING, h * SPACING, d * SPACING),
    );
    return Array.from({ length: blocks }, (_, b) => {
      const first = layout.cells.find(
        (c) =>
          (c.coords[3] ?? 0) === b + (layout.origin[3] ?? 0) &&
          c.coords.slice(0, 3).every((v, axis) => v === layout.origin[axis]),
      )!;
      const center = first.position.clone().add({
        x: ((w - 1) * SPACING) / 2,
        y: (-(h - 1) * SPACING) / 2,
        z: (-(d - 1) * SPACING) / 2,
      });
      return { geometry, center };
    });
  }, [layout]);

  const focusPlane = useMemo(() => {
    if (focus == null) return undefined;
    const cell = layout.cells.find(
      (c) =>
        c.coords[2] === focus &&
        c.coords[0] === layout.origin[0] &&
        c.coords[1] === layout.origin[1],
    );
    return cell?.position.z;
  }, [focus, layout]);

  const hoverCell =
    hover != null ? layout.cells.find((c) => c.index === hover) : undefined;
  const AXES = "xyz";

  return (
    <group ref={group}>
      {/* something to grab anywhere on the volume, to turn it */}
      <mesh
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          press.current = {
            x: e.clientX,
            y: e.clientY,
            lastX: e.clientX,
            lastY: e.clientY,
            moved: false,
          };
          turn.current.vYaw = turn.current.vPitch = 0;
          gl.domElement.style.cursor = "grabbing";
        }}
      >
        <sphereGeometry args={[layout.radius, 16, 12]} />
        {/* its far side, so that tiles in front are hit first */}
        <meshBasicMaterial
          transparent
          opacity={0}
          depthWrite={false}
          side={BackSide}
        />
      </mesh>

      {boxes.map((b, i) => (
        <lineSegments key={i} geometry={b.geometry} position={b.center}>
          <lineBasicMaterial color={palette.guide} transparent opacity={0.55} />
        </lineSegments>
      ))}

      {focusPlane != null && (
        <mesh position={[boxes[0].center.x, boxes[0].center.y, focusPlane]}>
          <planeGeometry
            args={[layout.sizes[0] * SPACING, layout.sizes[1] * SPACING]}
          />
          <meshBasicMaterial
            color={palette.accent}
            transparent
            opacity={0.08}
            depthWrite={false}
            side={DoubleSide}
          />
        </mesh>
      )}

      <Dots items={dots.solid} palette={palette} opacity={1} />
      <Dots items={dots.faint} palette={palette} opacity={0.2} />

      {layout.cells.map((cell) => {
        const p = pendingAt.get(cell.index);
        const rack = p && game.state.tileSets.find((s) => s.name === p.rack);
        const tile = p ? rack?.tiles[p.index] : board.tiles[cell.index];
        if (!tile || tile.empty) return null;
        const faded = !inFocus(cell);
        return (
          <sprite
            key={cell.index}
            position={cell.position}
            scale={[0.98, 0.98, 1]}
            onPointerDown={
              p && !faded
                ? (e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    onTilePress(
                      { kind: "pending", board: board.name, cell: cell.index },
                      tile,
                      e,
                    );
                  }
                : undefined
            }
          >
            <spriteMaterial
              map={cardTexture(tile.values[0] ?? "", tile.score, {
                bg: p
                  ? palette.pending
                  : (swatch(tile)?.fill ?? palette.tile.fill),
                ink: swatch(tile)?.ink ?? palette.tile.ink,
                edge: palette.tileEdge,
              })}
              transparent
              alphaTest={0.4}
              opacity={faded ? 0.16 : 1}
              depthWrite={!faded}
            />
          </sprite>
        );
      })}

      {hoverCell && (
        <mesh position={hoverCell.position}>
          <boxGeometry args={[SPACING * 0.8, SPACING * 0.8, SPACING * 0.8]} />
          <meshBasicMaterial
            color={palette.accent}
            transparent
            opacity={0.35}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* coordinates along three edges, and the axis names, for typing positions */}
      {layout.axes.map(({ axis, labels }) => (
        <group key={axis}>
          {labels.map((l, i) => (
            <sprite key={i} position={l.position} scale={[0.6, 0.6, 1]}>
              <spriteMaterial
                map={labelTexture(
                  l.text,
                  axis === 2 && focus === i ? palette.accent : palette.muted,
                )}
                transparent
                depthWrite={false}
              />
            </sprite>
          ))}
          <sprite
            position={labels[labels.length - 1].position
              .clone()
              .add(
                labels[1].position
                  .clone()
                  .sub(labels[0].position)
                  .multiplyScalar(1.1),
              )}
            scale={[0.75, 0.75, 1]}
          >
            <spriteMaterial
              map={labelTexture(AXES[axis], palette.accent)}
              transparent
              depthWrite={false}
            />
          </sprite>
        </group>
      ))}
    </group>
  );
}

function Dots({
  items,
  palette,
  opacity,
}: {
  items: { cell: VolumeCell; tone?: Tone }[];
  palette: Palette;
  opacity: number;
}) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    const color = new Color();
    items.forEach(({ cell, tone }, i) => {
      const r = tone ? 0.16 : 0.07;
      m.makeScale(r, r, r).setPosition(cell.position);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(
        i,
        color.set(tone ? palette.tones[tone].fill : palette.guide),
      );
    });
    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [items, palette]);
  if (items.length === 0) return null;
  return (
    <instancedMesh
      key={items.length}
      ref={ref}
      args={[dotGeometry, undefined, items.length]}
    >
      <meshBasicMaterial
        transparent
        opacity={opacity}
        depthWrite={opacity === 1}
      />
    </instancedMesh>
  );
}
