import { shape, TileSet } from "@motli/core";
import { VolumeView } from "./volumeRegistry";

/** Switches boards of 3+ dimensions between flat slices and a volume that can be turned */
export function ViewControls({
  board,
  view,
  setView,
}: {
  board: TileSet;
  view: VolumeView;
  setView: (v: VolumeView) => void;
}) {
  const layers = shape(board)[2];
  return (
    <div className="view-controls" role="toolbar" aria-label="Board view">
      <div className="segmented">
        {(["flat", "3d"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={view.mode === mode}
            onClick={() => setView({ ...view, mode })}
          >
            {mode === "flat" ? "Flat" : "3D"}
          </button>
        ))}
      </div>
      {view.mode === "3d" && (
        <>
          <label className="layer-picker">
            <span>Layer</span>
            <select
              value={view.focus ?? ""}
              onChange={(e) =>
                setView({
                  ...view,
                  focus:
                    e.target.value === "" ? undefined : Number(e.target.value),
                })
              }
            >
              <option value="">all</option>
              {Array.from({ length: layers }, (_, i) => (
                <option key={i} value={i}>
                  z {i + 1}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="text-button"
            onClick={() => setView({ ...view, reset: view.reset + 1 })}
          >
            Reset view
          </button>
          <span className="hint">Drag to turn</span>
        </>
      )}
    </div>
  );
}
