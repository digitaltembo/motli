/**
 * Lets HTML drag and drop reach cells drawn by three.js: volumes register a function finding
 * the cell under a point on the screen. Kept free of three.js, so the flat themes only load
 * it when a volume is shown
 */
export type VolumeTarget = { board: string; cell: number };
type Picker = (clientX: number, clientY: number) => VolumeTarget | undefined;

const pickers = new Set<Picker>();

export function registerVolume(picker: Picker) {
  pickers.add(picker);
  return () => {
    pickers.delete(picker);
  };
}

export function pickVolume(clientX: number, clientY: number) {
  for (const picker of pickers) {
    const target = picker(clientX, clientY);
    if (target) return target;
  }
  return undefined;
}

/** Whether a tile is being dragged, so volumes show where it would land */
export const dragging = { active: false };

/** How boards of 3+ dimensions are shown */
export type VolumeView = {
  mode: "flat" | "3d";
  /** Only this layer (along z) is shown solid and can be placed on; all if undefined */
  focus?: number;
  /** Bumped to put the rotation back to how it started */
  reset: number;
};
