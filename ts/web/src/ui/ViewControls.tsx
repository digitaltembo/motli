import { shape, TileSet } from "@motli/core";
import { VolumeView } from "./volumeRegistry";
import { say } from "../text";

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
    <div
      className="view-controls"
      role="toolbar"
      aria-label={say("view.label")}
    >
      <div className="segmented">
        {(["flat", "3d"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={view.mode === mode}
            onClick={() => setView({ ...view, mode })}
          >
            {say(mode === "flat" ? "view.flat" : "view.3d")}
          </button>
        ))}
      </div>
      {view.mode === "3d" && (
        <>
          <label className="layer-picker">
            <span>{say("view.layer")}</span>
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
              <option value="">{say("view.allLayers")}</option>
              {Array.from({ length: layers }, (_, i) => (
                <option key={i} value={i}>
                  {say("view.layerNumber", { number: i + 1 })}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="text-button"
            onClick={() => setView({ ...view, reset: view.reset + 1 })}
          >
            {say("view.reset")}
          </button>
          <span className="hint">{say("view.drag")}</span>
        </>
      )}
    </div>
  );
}
