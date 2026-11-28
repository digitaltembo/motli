import type { CSSProperties } from "react";
import type { Skin } from "./skins";

/**
 * The colors every game is drawn with, one scheme per theme. Games don't get colors of
 * their own: core marks tiles and cells with semantic colors (Tile.colors), which map to
 * the tones here, so a bonus square, a letter in the right place and the letter a puzzle
 * requires all look like everything else in the theme that means the same thing
 */

/**
 * - bonus-1 to bonus-4: cells worth more, from least to most (gridwords' premium squares)
 * - good: right (wordguess's letter in the right place)
 * - near: partly right, or required (wordguess's letter in the wrong place, MixWords'
 *   required tiles)
 * - miss: wrong, or used up (wordguess's letter not in the answer)
 */
export const TONES = [
  "bonus-1",
  "bonus-2",
  "bonus-3",
  "bonus-4",
  "good",
  "near",
  "miss",
] as const;
export type Tone = (typeof TONES)[number];

/**
 * The tone for a tile or cell's colors (core's numbers, 1 to 7, in TONES order). A tile
 * marked for each of several boards (0 where nothing's known) only has one if every board
 * that knows something agrees; splitTone draws the rest
 */
export function toneOf(colors: number[]): Tone | undefined {
  const known = colors.length > 1 ? colors.filter((c) => c > 0) : colors;
  const c = known[0];
  return c == null || known.some((k) => k !== c) ? undefined : TONES[c - 1];
}

/** The class marking a tile or cell with its tone (styles.css colors it) */
export function toneClass(colors: number[]) {
  const tone = toneOf(colors);
  return tone ? `tone-${tone}` : "";
}

/**
 * How a tile marked once for each of several boards (a key, in wordguess with several
 * words) is drawn: its tone on each board side by side, in board order (untried ones
 * plain). Undefined when it's marked the same everywhere, so its tone class is enough
 */
export function splitTone(colors: number[]): CSSProperties | undefined {
  if (colors.length < 2 || colors.every((c) => c === colors[0])) {
    return undefined;
  }
  const tones = colors.map((c) => TONES[c - 1] as Tone | undefined);
  const share = 100 / tones.length;
  const stops = tones.map((t, i) => {
    const fill = t ? `var(--${t})` : "var(--tile)";
    return `${fill} ${i * share}% ${(i + 1) * share}%`;
  });
  // the ink of the tone covering the most of it
  const counts = new Map<Tone | undefined, number>();
  tones.forEach((t) => counts.set(t, (counts.get(t) ?? 0) + 1));
  const most = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return {
    background: `linear-gradient(to right, ${stops.join(", ")})`,
    color: most ? `var(--${most}-ink)` : "var(--tile-ink)",
  };
}

/** Labels printed on bonus cells, by tone */
export const BONUS_LABEL: Partial<Record<Tone, string>> = {
  "bonus-1": "DL",
  "bonus-2": "TL",
  "bonus-3": "DW",
  "bonus-4": "TW",
};

export type Swatch = { fill: string; ink: string };

/**
 * The colors a theme offers games, each soft (for large or quiet areas) and strong (to
 * stand out). Every theme has the same set, all drawn from one base palette, in shades
 * that suit the theme:
 * - lava: molten lava, #780000
 * - brick: brick red, #c1121f
 * - sand: papaya whip, #fdf0d5, and darker, duller sands
 * - navy: deep space blue, #003049
 * - steel: steel blue, #669bbc
 * - pine: a deep, slightly blue green to go with them
 *
 * Reds read as errors, so they're kept to boards (bonus cells); tiles are marked in pine
 */
export const COLORS = [
  "lava",
  "brick",
  "sand",
  "navy",
  "steel",
  "pine",
] as const;
export type ColorName = (typeof COLORS)[number];
type ColorSet = Record<ColorName, { soft: Swatch; strong: Swatch }>;

/** What each role on the table is drawn with, the same in every theme */
const ROLES = {
  tones: {
    // one ramp, from light to deep, as cells are worth more
    "bonus-1": ["steel", "soft"],
    "bonus-2": ["steel", "strong"],
    "bonus-3": ["navy", "strong"],
    "bonus-4": ["lava", "strong"],
    good: ["pine", "strong"],
    near: ["navy", "strong"],
    miss: ["sand", "strong"],
  },
  // tiles picked out: the word being spelled, a drop's landing place
  highlight: ["pine", "strong"],
  pending: ["pine", "soft"],
} as const satisfies {
  tones: Record<Tone, readonly [ColorName, "soft" | "strong"]>;
  highlight: readonly [ColorName, "soft" | "strong"];
  pending: readonly [ColorName, "soft" | "strong"];
};

/** A theme: its page and table, and its colors */
type Theme = {
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentInk: string;
  error: string;
  /** Empty cells on a board */
  cell: string;
  tile: Swatch;
  tileEdge: string;
  /** Lines and marks drawn over the table, like a volume's edges and empty cells */
  guide: string;
  /** The cloth the tabletop theme's board sits on */
  felt: string;
  colors: ColorSet;
};

export type Palette = Omit<Theme, "colors"> & {
  colors: ColorSet;
  /** Tiles placed this turn, not yet played */
  pending: string;
  /** Tiles picked out: in the word being spelled, selected, or where a drop will land */
  highlight: Swatch;
  tones: Record<Tone, Swatch>;
};

function palette(theme: Theme): Palette {
  const pick = ([name, shade]: readonly [ColorName, "soft" | "strong"]) =>
    theme.colors[name][shade];
  return {
    ...theme,
    pending: pick(ROLES.pending).fill,
    highlight: pick(ROLES.highlight),
    tones: Object.fromEntries(
      TONES.map((tone) => [tone, pick(ROLES.tones[tone])]),
    ) as Record<Tone, Swatch>,
  };
}

const swatch = (fill: string, ink: string): Swatch => ({ fill, ink });

export const PALETTES: Record<Skin, Palette> = {
  // papaya paper, navy ink
  minimal: palette({
    bg: "#fdf0d5",
    surface: "#fffaf0",
    ink: "#003049",
    muted: "#55788f",
    line: "#ecdab6",
    accent: "#003049",
    accentInk: "#fdf0d5",
    error: "#c1121f",
    cell: "#f6e4c0",
    tile: swatch("#fffaf0", "#003049"),
    tileEdge: "#e2cba0",
    guide: "#c9b48c",
    felt: "#003049",
    colors: {
      lava: {
        soft: swatch("#f0d2c8", "#780000"),
        strong: swatch("#780000", "#fdf0d5"),
      },
      brick: {
        soft: swatch("#f9d6cf", "#8f0d17"),
        strong: swatch("#c1121f", "#fdf0d5"),
      },
      sand: {
        soft: swatch("#f6e4c0", "#6b5735"),
        strong: swatch("#b7a07a", "#fffaf0"),
      },
      navy: {
        soft: swatch("#d3dee5", "#003049"),
        strong: swatch("#003049", "#fdf0d5"),
      },
      steel: {
        soft: swatch("#d5e5ef", "#1d4a66"),
        strong: swatch("#669bbc", "#002235"),
      },
      pine: {
        soft: swatch("#d4e7da", "#1f4d3a"),
        strong: swatch("#2e7a5a", "#fdf0d5"),
      },
    },
  }),
  // deep space: navy dark, papaya ink, steel and brick lights
  midnight: palette({
    bg: "#001520",
    surface: "#001e2e",
    ink: "#fdf0d5",
    muted: "#7fa7c1",
    line: "#0c3a54",
    accent: "#669bbc",
    accentInk: "#001520",
    error: "#ff5c66",
    cell: "#00202f",
    tile: swatch("#0c3a54", "#fdf0d5"),
    tileEdge: "#24597a",
    guide: "#24597a",
    felt: "#001e2e",
    colors: {
      lava: {
        soft: swatch("#2f0a0c", "#f2a7a3"),
        strong: swatch("#a01418", "#fdf0d5"),
      },
      brick: {
        soft: swatch("#5a141c", "#ffd0cc"),
        strong: swatch("#e23542", "#fdf0d5"),
      },
      sand: {
        soft: swatch("#2a2a24", "#c9bb9c"),
        strong: swatch("#0a1820", "#5f7484"),
      },
      navy: {
        soft: swatch("#062a3e", "#a7c7db"),
        strong: swatch("#2a6f9a", "#fdf0d5"),
      },
      steel: {
        soft: swatch("#123f5a", "#bcd7e8"),
        strong: swatch("#669bbc", "#001520"),
      },
      pine: {
        soft: swatch("#0f3b31", "#a9dcc5"),
        strong: swatch("#3ea37b", "#001520"),
      },
    },
  }),
  // papaya tiles on a cream board, over deep blue cloth
  tabletop: palette({
    bg: "#001c2b",
    surface: "#00283c",
    ink: "#fdf0d5",
    muted: "#94b6cc",
    line: "#0f4461",
    accent: "#3ea37b",
    accentInk: "#001c2b",
    error: "#ff6b6b",
    cell: "#f1ddb6",
    tile: swatch("#fdf0d5", "#003049"),
    tileEdge: "#d6bd8f",
    guide: "#f1ddb6",
    felt: "#063a55",
    colors: {
      lava: {
        soft: swatch("#e9c3b8", "#780000"),
        strong: swatch("#780000", "#fdf0d5"),
      },
      brick: {
        soft: swatch("#f6c9c0", "#7a0a12"),
        strong: swatch("#c1121f", "#fdf0d5"),
      },
      sand: {
        soft: swatch("#f1ddb6", "#6b5735"),
        strong: swatch("#a8916b", "#fdf0d5"),
      },
      navy: {
        soft: swatch("#c9d7e0", "#003049"),
        strong: swatch("#003049", "#fdf0d5"),
      },
      steel: {
        soft: swatch("#bdd5e4", "#1d4a66"),
        strong: swatch("#669bbc", "#002235"),
      },
      pine: {
        soft: swatch("#cfe2d3", "#1f4d3a"),
        strong: swatch("#2e7a5a", "#fdf0d5"),
      },
    },
  }),
};

/** The palette as CSS custom properties, for the flat themes and the rest of the page */
export function paletteVars(p: Palette): Record<string, string> {
  const vars: Record<string, string> = {
    "--bg": p.bg,
    "--surface": p.surface,
    "--ink": p.ink,
    "--muted": p.muted,
    "--line": p.line,
    "--accent": p.accent,
    "--accent-ink": p.accentInk,
    "--error": p.error,
    "--cell-bg": p.cell,
    "--tile": p.tile.fill,
    "--tile-ink": p.tile.ink,
    "--tile-edge": p.tileEdge,
    "--pending": p.pending,
    "--highlight": p.highlight.fill,
    "--highlight-ink": p.highlight.ink,
    "--guide": p.guide,
  };
  for (const name of COLORS) {
    for (const shade of ["soft", "strong"] as const) {
      vars[`--${name}-${shade}`] = p.colors[name][shade].fill;
      vars[`--${name}-${shade}-ink`] = p.colors[name][shade].ink;
    }
  }
  for (const tone of TONES) {
    vars[`--${tone}`] = p.tones[tone].fill;
    vars[`--${tone}-ink`] = p.tones[tone].ink;
  }
  return vars;
}

/** Puts the theme's palette on the page */
export function applyPalette(skin: Skin) {
  const style = document.documentElement.style;
  for (const [name, value] of Object.entries(paletteVars(PALETTES[skin]))) {
    style.setProperty(name, value);
  }
}
