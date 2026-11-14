import { useEffect } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { MathUtils, PerspectiveCamera } from "three";
import { TileSet } from "@motli/core";
import { DragSource, Game } from "../game/useGame";
import { VolumeView } from "../ui/volumeRegistry";
import { VolumeBoard } from "./VolumeBoard";
import { PALETTES } from "../ui/palette";
import { Skin } from "../ui/skins";
import { volumeLayout } from "./volume";
import { ThreeEvent } from "@react-three/fiber";
import { Tile } from "@motli/core";

/** Keeps the whole volume in view, whichever way it's turned */
function Framing({ radius }: { radius: number }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const cam = camera as PerspectiveCamera;
    const half = MathUtils.degToRad(cam.fov / 2);
    const aspect = size.width / size.height;
    // the narrower of the two directions decides
    const fit = Math.min(Math.tan(half), Math.tan(half) * aspect);
    cam.position.set(0, 0, (radius / fit) * 1.02);
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
  }, [camera, size, radius]);
  return null;
}

/** A volume on its own canvas, for the flat themes */
export default function VolumeCanvas({
  board,
  game,
  skin,
  view,
  selected,
  onCellClick,
  onTilePress,
}: {
  board: TileSet;
  game: Game;
  skin: Skin;
  view: VolumeView;
  selected?: DragSource;
  onCellClick: (cell: number) => void;
  onTilePress: (
    source: DragSource,
    tile: Tile,
    e: ThreeEvent<PointerEvent>,
  ) => void;
}) {
  const radius = volumeLayout(board).radius;
  return (
    <Canvas
      className="volume-canvas"
      data-volume=""
      dpr={[1, 2]}
      camera={{ fov: 30, near: 0.1, far: 500 }}
      gl={{ antialias: true, alpha: true }}
    >
      <Framing radius={radius} />
      <VolumeBoard
        board={board}
        game={game}
        palette={PALETTES[skin]}
        focus={view.focus}
        resetKey={view.reset}
        selected={selected}
        onCellClick={onCellClick}
        onTilePress={onTilePress}
      />
    </Canvas>
  );
}
