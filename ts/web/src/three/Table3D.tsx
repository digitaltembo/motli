import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import {
  Color,
  Group,
  MathUtils,
  MeshPhysicalMaterial,
  PCFSoftShadowMap,
  Plane,
  PlaneGeometry,
  Raycaster,
  Vector2,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Tile } from "@motli/core";
import { sound } from "../audio/sound";
import { isVolumeBoard } from "../game/layout";
import { BONUS_LABEL, PALETTES, toneOf } from "../ui/palette";
import { dragging, pickVolume, VolumeView } from "../ui/volumeRegistry";
import { VolumeBoard } from "./VolumeBoard";
import { DragSource, DropTarget, Game } from "../game/useGame";
import {
  clearTextures,
  feltTexture,
  labelTexture,
  letterTexture,
  nameTexture,
  woodTexture,
} from "./textures";
import { cellAt, Cell3D, layoutScene, Scene, Tile3D, U } from "./layout3d";

const TILE = 0.92 * U;
const THICK = 0.3;
const tileGeometry = new RoundedBoxGeometry(TILE, THICK, TILE, 4, 0.085);
const faceGeometry = new PlaneGeometry(TILE * 0.9, TILE * 0.9);
const cellGeometry = new RoundedBoxGeometry(U * 0.96, 0.06, U * 0.96, 2, 0.03);

/** This is the tabletop theme's table */
const PALETTE = PALETTES.tabletop;

/** A tile, sprung toward where the layout puts it, so it tips as it moves and hops into place */
const TileMesh = memo(function TileMesh({
  t,
  dragPoint,
  hovered,
  onPointerDown,
  onPointerUp,
  onPointerOver,
  onPointerOut,
  delay,
}: {
  t: Tile3D;
  /** Where the pointer is dragging it, if it's being dragged */
  dragPoint?: Vector3;
  hovered: boolean;
  onPointerDown: (e: ThreeEvent<PointerEvent>, t: Tile3D) => void;
  onPointerUp: (e: ThreeEvent<PointerEvent>, t: Tile3D) => void;
  onPointerOver: (e: ThreeEvent<PointerEvent>, t: Tile3D) => void;
  onPointerOut: (e: ThreeEvent<PointerEvent>, t: Tile3D) => void;
  delay: number;
}) {
  const group = useRef<Group>(null);
  const velocity = useRef(new Vector3());
  const start = useRef<number>(undefined);
  const tone = toneOf(t.tile.colors);
  // tiles picked out (e.g. in the word being spelled) take the highlight
  const swatch = t.traced
    ? PALETTE.highlight
    : tone
      ? PALETTE.tones[tone]
      : PALETTE.tile;
  const bodyColor = swatch.fill;
  const body = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: bodyColor,
        roughness: 0.38,
        clearcoat: 0.7,
        clearcoatRoughness: 0.25,
        sheen: 0.2,
      }),
    [bodyColor],
  );
  const face = letterTexture(
    t.tile.values[0] ?? "",
    t.showScore ? t.tile.score : 0,
    swatch.ink,
  );
  useEffect(() => () => body.dispose(), [body]);

  const glow = t.traced ? 0.18 : t.pending ? 0.12 : hovered ? 0.06 : 0;
  useEffect(() => {
    body.emissive = new Color(
      t.traced ? PALETTE.highlight.fill : PALETTE.pending,
    );
    body.emissiveIntensity = glow;
  }, [body, glow, t.traced]);

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const time = state.clock.elapsedTime;
    if (start.current == null) {
      // dealt: tiles drop in from above, one after another
      start.current = time + delay;
      g.position.set(
        t.x + (Math.random() - 0.5) * 0.6,
        5 + Math.random() * 2,
        t.z - 2,
      );
      g.rotation.set(
        Math.random() - 0.5,
        Math.random() * 2,
        Math.random() - 0.5,
      );
    }
    if (time < start.current) return;
    dt = Math.min(dt, 1 / 30);
    const p = g.position;
    const target = dragPoint
      ? new Vector3(dragPoint.x, 0.75, dragPoint.z)
      : new Vector3(
          t.x,
          THICK / 2 +
            (hovered && t.role !== "none" ? 0.12 : 0) +
            (t.traced ? 0.1 : 0),
          t.z,
        );
    const distance = Math.hypot(target.x - p.x, target.z - p.z);
    // an arc: tiles travelling far are lifted off the table on the way
    if (!dragPoint) target.y += Math.min(distance * 0.45, 1.4);
    const stiffness = dragPoint ? 520 : 170;
    const damping = 2 * Math.sqrt(stiffness) * (dragPoint ? 0.85 : 0.62);
    const v = velocity.current;
    v.x += ((target.x - p.x) * stiffness - v.x * damping) * dt;
    v.y += ((target.y - p.y) * stiffness - v.y * damping) * dt;
    v.z += ((target.z - p.z) * stiffness - v.z * damping) * dt;
    p.addScaledVector(v, dt);
    if (p.y < THICK / 2) {
      // a little bounce off the table
      p.y = THICK / 2;
      v.y = Math.abs(v.y) * 0.25;
    }
    // tip in the direction it's moving, like a tile carried between fingers
    const tiltX = MathUtils.clamp(v.z * 0.05, -0.5, 0.5);
    const tiltZ = MathUtils.clamp(-v.x * 0.05, -0.5, 0.5);
    g.rotation.x = MathUtils.damp(g.rotation.x, tiltX, 14, dt);
    g.rotation.z = MathUtils.damp(g.rotation.z, tiltZ, 14, dt);
    g.rotation.y = MathUtils.damp(g.rotation.y, 0, 10, dt);
    // squash on landing
    const squash = MathUtils.clamp(-v.y * 0.015, 0, 0.12);
    const s = t.scale;
    g.scale.set(
      s * (1 + squash * 0.5),
      s * (1 - squash),
      s * (1 + squash * 0.5),
    );
  });

  return (
    <group ref={group}>
      <mesh
        geometry={tileGeometry}
        material={body}
        castShadow
        receiveShadow
        onPointerDown={(e) => onPointerDown(e, t)}
        onPointerUp={(e) => onPointerUp(e, t)}
        onPointerOver={(e) => onPointerOver(e, t)}
        onPointerOut={(e) => onPointerOut(e, t)}
      />
      <mesh
        geometry={faceGeometry}
        rotation-x={-Math.PI / 2}
        position-y={THICK / 2 + 0.002}
      >
        <meshStandardMaterial
          map={face}
          transparent
          roughness={0.6}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      </mesh>
    </group>
  );
});

function CellMesh({
  c,
  highlight,
  onClick,
}: {
  c: Cell3D;
  highlight: boolean;
  onClick: (c: Cell3D) => void;
}) {
  const swatch = c.tone ? PALETTE.tones[c.tone] : undefined;
  const label = c.tone ? BONUS_LABEL[c.tone] : undefined;
  return (
    <group position={[c.x, 0, c.z]}>
      <mesh
        geometry={cellGeometry}
        position-y={0.03}
        receiveShadow
        onClick={(e) => {
          if (e.delta < 6) {
            e.stopPropagation();
            onClick(c);
          }
        }}
      >
        <meshStandardMaterial
          color={
            highlight ? PALETTE.highlight.fill : (swatch?.fill ?? PALETTE.cell)
          }
          roughness={0.85}
          emissive={highlight ? PALETTE.highlight.fill : "#000000"}
          emissiveIntensity={highlight ? 0.35 : 0}
        />
      </mesh>
      {label && (
        <mesh rotation-x={-Math.PI / 2} position-y={0.062}>
          <planeGeometry args={[0.8, 0.8]} />
          <meshBasicMaterial
            map={labelTexture(label, swatch?.ink ?? PALETTE.ink)}
            transparent
            opacity={0.85}
          />
        </mesh>
      )}
    </group>
  );
}

/** Frames the table: tilted towards the player, drifting slightly with the pointer */
function CameraRig({ scene }: { scene: Scene }) {
  const { camera, size, pointer } = useThree();
  const look = useRef(new Vector3());
  useFrame((_, dt) => {
    const { x0, x1, z0, z1 } = scene.bounds;
    const center = new Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2 + 0.2);
    const tilt = MathUtils.degToRad(38); // from straight down
    const fov = MathUtils.degToRad((camera as { fov?: number }).fov ?? 35);
    const aspect = size.width / size.height;
    const width = x1 - x0;
    const depth = (z1 - z0) * Math.cos(tilt) + 1.2;
    const fit = Math.max(width / aspect, depth) / (2 * Math.tan(fov / 2));
    const distance = fit * 1.08;
    const target = new Vector3(
      center.x + pointer.x * 0.4,
      center.y + distance * Math.cos(tilt),
      center.z + distance * Math.sin(tilt) + pointer.y * -0.3,
    );
    camera.position.lerp(target, 1 - Math.exp(-dt * 3));
    look.current.lerp(center, 1 - Math.exp(-dt * 3));
    camera.lookAt(look.current);
  });
  return null;
}

function Table({ game, view }: { game: Game; view: VolumeView }) {
  const [selected, setSelected] = useState<DragSource>();
  const [drag, setDrag] = useState<{
    id: string;
    source: DragSource;
    /** Set for tiles that aren't otherwise shown as tiles (pending tiles in a volume) */
    tile?: Tile3D;
    point: Vector3;
    moved: boolean;
    x0: number;
    y0: number;
  }>();
  const [hover, setHover] = useState<string>();
  const [dropCell, setDropCell] = useState<string>();
  const swiping = useRef(false);
  const selecting = useRef(false);
  const scene = useMemo(
    () =>
      layoutScene(
        game,
        selected,
        (b) => view.mode === "3d" && isVolumeBoard(b),
      ),
    [game, selected, view.mode],
  );
  // the plane of the table's surface, where the pointer is aiming
  const plane = useMemo(() => new Plane(new Vector3(0, 1, 0), -THICK / 2), []);
  const { gl, camera } = useThree();
  const raycaster = useMemo(() => new Raycaster(), []);

  useEffect(() => setSelected(undefined), [game.state]);
  useEffect(() => {
    gl.domElement.style.cursor = drag?.moved
      ? "grabbing"
      : hover
        ? "pointer"
        : "auto";
  }, [gl, drag, hover]);

  /** The point on the table under the pointer */
  const tablePoint = (clientX: number, clientY: number) => {
    const r = gl.domElement.getBoundingClientRect();
    const ndc = new Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(plane, new Vector3()) ?? undefined;
  };

  const targetAt = (
    x: number,
    z: number,
    clientX?: number,
    clientY?: number,
  ): DropTarget => {
    const volume =
      clientX != null && clientY != null
        ? pickVolume(clientX, clientY)
        : undefined;
    if (volume) return { kind: "cell", ...volume };
    const cell = cellAt(scene, x, z);
    if (cell) return { kind: "cell", board: cell.board, cell: cell.index };
    const r = scene.rackZone;
    return r && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1
      ? { kind: "rack" }
      : null;
  };

  // drags follow the pointer anywhere on the page, until it's released
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const handlers = useRef({ targetAt, tablePoint, game, selected });
  handlers.current = { targetAt, tablePoint, game, selected };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const { tablePoint, targetAt } = handlers.current;
      const point = tablePoint(e.clientX, e.clientY);
      if (!point) return;
      const moved =
        d.moved || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 5;
      if (moved && !d.moved) {
        sound.play("pick");
        setSelected(undefined);
        dragging.active = true;
      }
      const target = targetAt(point.x, point.z, e.clientX, e.clientY);
      setDropCell(
        target?.kind === "cell" ? `${target.board}:${target.cell}` : undefined,
      );
      setDrag({ ...d, point, moved });
    };
    const up = (e: PointerEvent) => {
      swiping.current = false;
      selecting.current = false;
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = undefined;
      dragging.active = false;
      setDrag(undefined);
      setDropCell(undefined);
      const { tablePoint, targetAt, game, selected } = handlers.current;
      const moved =
        d.moved || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 5;
      if (!moved) {
        // a click: rack tiles are picked up to place by clicking a cell; pending ones go back
        if (d.source.kind === "rack") {
          const s = d.source;
          const same =
            selected?.kind === "rack" &&
            selected.set === s.set &&
            selected.index === s.index;
          setSelected(same ? undefined : s);
          sound.play(same ? "slide" : "pick");
        } else if (d.source.kind === "pending") {
          game.drop(d.source, { kind: "rack" });
          sound.play("slide");
        }
        return;
      }
      const point = tablePoint(e.clientX, e.clientY) ?? d.point;
      const target = targetAt(point.x, point.z, e.clientX, e.clientY);
      const ok = game.drop(d.source, target);
      sound.play(ok && target?.kind === "cell" ? "place" : "slide");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  const onDown = (e: ThreeEvent<PointerEvent>, t: Tile3D) => {
    if (e.button !== 0 || game.handOver) return;
    e.stopPropagation();
    if (t.role === "drag" && t.source) {
      const point =
        tablePoint(e.clientX, e.clientY) ?? new Vector3(t.x, 0, t.z);
      const d = {
        id: t.id,
        source: t.source,
        point,
        moved: false,
        x0: e.clientX,
        y0: e.clientY,
      };
      dragRef.current = d;
      setDrag(d);
    } else if (t.role === "swipe") {
      swiping.current = true;
      game.tap(t.set, t.index);
    } else if (t.role === "select" && t.selectable) {
      selecting.current = true;
      game.select(t.selectable.board, t.selectable.cell, "start");
    }
  };

  /** Pressing a pending tile in a volume: dragged as a tile, from where it was */
  const onVolumeTilePress = (
    source: DragSource,
    tile: Tile,
    e: ThreeEvent<PointerEvent>,
  ) => {
    if (game.handOver) return;
    const point = tablePoint(e.clientX, e.clientY) ?? new Vector3();
    const d = {
      id: tile.id,
      source,
      tile: {
        id: tile.id,
        tile,
        x: point.x,
        z: point.z,
        scale: 1,
        role: "drag" as const,
        source,
        set: "",
        index: 0,
        showScore: true,
      },
      point,
      moved: false,
      x0: e.clientX,
      y0: e.clientY,
    };
    dragRef.current = d;
    setDrag(d);
  };

  const onUp = (e: ThreeEvent<PointerEvent>, t: Tile3D) => {
    if (selecting.current && t.selectable) {
      selecting.current = false;
      game.select(t.selectable.board, t.selectable.cell, "end");
      return;
    }
    if (!dragRef.current && e.delta < 6 && t.role === "tap") {
      game.tap(t.set, t.index);
    }
  };

  const onOver = (e: ThreeEvent<PointerEvent>, t: Tile3D) => {
    e.stopPropagation();
    if (t.role !== "none") setHover(t.id);
    if (swiping.current && t.role === "swipe") {
      game.swipe(t.set, t.index);
    }
    if (selecting.current && t.selectable) {
      game.select(t.selectable.board, t.selectable.cell, "move");
    }
  };
  const onOut = (_: ThreeEvent<PointerEvent>, t: Tile3D) => {
    setHover((h) => (h === t.id ? undefined : h));
  };

  const onCell = (c: Cell3D) => {
    if (selected) {
      const ok = game.drop(selected, {
        kind: "cell",
        board: c.board,
        cell: c.index,
      });
      sound.play(ok ? "place" : "slide");
      setSelected(undefined);
    }
  };

  const wood = woodTexture("#6b4428", "#2a160a", 3);
  const rackWood = woodTexture("#8a5a33", "#3b2210", 7);
  const felt = feltTexture(PALETTE.felt);
  const { x0, x1, z0, z1 } = scene.bounds;

  return (
    <>
      <CameraRig scene={scene} />
      <hemisphereLight args={["#fff4e0", "#2a1d12", 0.7]} />
      <directionalLight
        position={[(x0 + x1) / 2 - 6, 14, (z0 + z1) / 2 + 4]}
        intensity={2.3}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={18}
        shadow-camera-bottom={-18}
        shadow-bias={-0.0004}
        shadow-radius={4}
      />
      <pointLight
        position={[(x0 + x1) / 2 + 6, 6, z1 + 2]}
        intensity={14}
        color="#ffd9a8"
        distance={30}
      />

      {/* the table */}
      <mesh
        rotation-x={-Math.PI / 2}
        position={[0, -0.18, (z0 + z1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[120, 120]} />
        <meshStandardMaterial map={felt} roughness={0.95} />
      </mesh>

      {scene.slabs.map((s, i) => (
        <mesh
          key={i}
          position={[s.x, s.kind === "rack" ? -0.06 : -0.1, s.z]}
          receiveShadow
          castShadow
        >
          <boxGeometry args={[s.w, s.kind === "rack" ? 0.12 : 0.16, s.d]} />
          <meshStandardMaterial
            map={s.kind === "rack" ? rackWood : wood}
            roughness={0.6}
          />
        </mesh>
      ))}

      {scene.cells.map((c) => (
        <CellMesh
          key={c.key}
          c={c}
          highlight={c.traced || dropCell === c.key}
          onClick={onCell}
        />
      ))}

      {scene.labels.map((l) => (
        <mesh key={l.key} rotation-x={-Math.PI / 2} position={[l.x, 0.01, l.z]}>
          <planeGeometry
            args={l.wide ? [l.size * 5.3, l.size] : [l.size, l.size]}
          />
          <meshBasicMaterial
            map={
              l.wide
                ? nameTexture(l.text, PALETTE.ink)
                : labelTexture(l.text, PALETTE.guide, 600)
            }
            transparent
          />
        </mesh>
      ))}

      {scene.tiles.map((t, i) => (
        <TileMesh
          key={t.id}
          t={t}
          delay={i * 0.012}
          dragPoint={drag?.id === t.id && drag.moved ? drag.point : undefined}
          hovered={hover === t.id}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerOver={onOver}
          onPointerOut={onOut}
        />
      ))}

      {/* a pending tile dragged out of a volume, where it's drawn as a card */}
      {drag?.tile && drag.moved && (
        <TileMesh
          key={`dragging:${drag.id}`}
          t={drag.tile}
          delay={0}
          dragPoint={drag.point}
          hovered={false}
          onPointerDown={() => {}}
          onPointerUp={() => {}}
          onPointerOver={() => {}}
          onPointerOut={() => {}}
        />
      )}

      {scene.volumes.map((v) => (
        <group key={v.board.name} position={[0, v.radius * 0.55, v.z]}>
          <VolumeBoard
            board={v.board}
            game={game}
            palette={PALETTE}
            focus={view.focus}
            resetKey={view.reset}
            // face the camera, which looks down at the table
            basePitch={-MathUtils.degToRad(52)}
            selected={selected}
            onCellClick={(cell) => {
              if (selected) {
                const ok = game.drop(selected, {
                  kind: "cell",
                  board: v.board.name,
                  cell,
                });
                sound.play(ok ? "place" : "slide");
                setSelected(undefined);
              }
            }}
            onTilePress={onVolumeTilePress}
          />
        </group>
      ))}
    </>
  );
}

/** The tabletop theme: resin tiles on a wooden board, drawn with three.js */
export default function Table3D({
  game,
  view,
}: {
  game: Game;
  view: VolumeView;
}) {
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    document.fonts?.ready.then(() => {
      clearTextures();
      setFontsReady(true);
    });
  }, []);
  return (
    <div className="three-table">
      <Canvas
        key={fontsReady ? "fonts" : "fallback"}
        shadows={{ type: PCFSoftShadowMap }}
        dpr={[1, 2]}
        camera={{ fov: 35, position: [0, 20, 16], near: 0.1, far: 200 }}
        gl={{ antialias: true }}
      >
        <color attach="background" args={[PALETTE.bg]} />
        <fog attach="fog" args={[PALETTE.bg, 30, 80]} />
        <Table game={game} view={view} />
      </Canvas>
    </div>
  );
}
