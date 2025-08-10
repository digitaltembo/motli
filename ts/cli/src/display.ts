import { State, Tile, TileSet, TileSetDisplay } from "@motli/core";

const C = {
  RESET: "\x1b[0m",
  BRIGHT: "\x1b[1m",
  DIM: "\x1b[2m",
  UNDERSCORE: "\x1b[4m",
  BLINK: "\x1b[5m",
  REVERSE: "\x1b[7m",
  HIDDEN: "\x1b[8m",
  FG_BLACK: "\x1b[30m",
  FG_RED: "\x1b[31m",
  FG_GREEN: "\x1b[32m",
  FG_YELLOW: "\x1b[33m",
  FG_BLUE: "\x1b[34m",
  FG_MAGENTA: "\x1b[35m",
  FG_CYAN: "\x1b[36m",
  FG_WHITE: "\x1b[37m",
  FG_GRAY: "\x1b[90m",
  BG_BLACK: "\x1b[40m",
  BG_RED: "\x1b[41m",
  BG_GREEN: "\x1b[42m",
  BG_YELLOW: "\x1b[43m",
  BG_BLUE: "\x1b[44m",
  BG_MAGENTA: "\x1b[45m",
  BG_CYAN: "\x1b[46m",
  BG_WHITE: "\x1b[47m",
  BG_GRAY: "\x1b[100m",
};

/** Prints the basic state of the game */
export function display(s: State) {
  let drawn = false;
  for (const setStyle of ["playArea", "board"]) {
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

function colored(s: string, colors: number[]) {
  const col = (col: string) => `${col}${s}${C.RESET}`;
  const bright = (col: string) => `${C.BRIGHT}${col}${s}${C.RESET}`;
  switch (colors[0]) {
    case 1:
      return bright(C.BG_CYAN);
    case 2:
      return col(C.BG_BLUE);
    case 3:
      return col(C.BG_MAGENTA);
    case 4:
      return col(C.BG_RED);
    default:
      return s;
  }
}
function displayTileRow(
  tiles: Tile[],
  maxTileWidth: number,
  display?: TileSetDisplay,
) {
  const t = (t: Tile) => {
    const contents =
      `${t.values.join("/") ?? ""}${display?.score ? subscript(t.score) : ""}`.padStart(
        maxTileWidth,
        display?.underline ? "_" : " ",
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
