import { styleText } from "node:util";

import { State, Tile, TileSet, TileSetDisplay } from "@motli/core";

/** Prints the basic state of the game */
export function display(s: State) {
  let drawn = false;
  for (const setStyle of ["playArea", "hand"]) {
    for (const set of s.tileSets) {
      if (set.display?.style === setStyle) {
        if (drawn) {
          console.log("---");
        }
        displayTileSet(set);
        drawn = true;
      }
    }
  }
}

export function displayTileSet(t: TileSet) {
  const width = t.dimensions.length
    ? t.dimensions[0]
    : Math.ceil(Math.sqrt(t.tiles.length));
  const maxTileWidth = t.tiles.reduce((acc, cur) => {
    const curTileWidth =
      cur.values.join("/").length +
      (t.display?.score ? cur.score.toString().length : 0);
    return Math.max(acc, curTileWidth);
  }, 1);
  // start with empty line
  console.log("");

  for (let i = 0; i < t.tiles.length; i += width) {
    displayTileRow(t.tiles.slice(i, i + width), maxTileWidth, t.display);
  }
  // end with empty line
  console.log("");
}

const COLOR_MAP = {
  1: "bgCyanBright",
  2: "bgBlue",
  3: "bgMagenta",
  4: "bgRed",
} as const satisfies Record<number, Parameters<typeof styleText>[0]>;

function colored(s: string, colors: number[]) {
  return styleText(
    colors.flatMap((c) =>
      c in COLOR_MAP ? [COLOR_MAP[c as keyof typeof COLOR_MAP]] : []
    ),
    s
  );
}
function displayTileRow(
  tiles: Tile[],
  maxTileWidth: number,
  display?: TileSetDisplay
) {
  const t = (t: Tile) => {
    const contents =
      `${t.values.join("/") ?? ""}${display?.score ? subscript(t.score) : ""}`.padStart(
        maxTileWidth,
        display?.underline ? "_" : " "
      );
    return colored(display?.boxed ? `[${contents}]` : contents, t.colors);
  };
  console.log(tiles.map(t).join(display?.underline ? "" : " "));
}

const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";
const ZERO_CHAR_POINT = "0".charCodeAt(0);
function subscript(n: number) {
  return [...n.toString()]
    .map((char) => SUBSCRIPTS[char.charCodeAt(0) - ZERO_CHAR_POINT])
    .join("");
}
