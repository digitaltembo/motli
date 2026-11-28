import { stripVTControlCharacters, styleText } from "node:util";

import {
  columnLabel,
  coordsAt,
  ND_AXES,
  State,
  Tile,
  TILE_COLOR,
  TileSet,
  TileSetDisplay,
} from "@motli/core";
import { t } from "./labels";
import { say } from "./text";

const STYLE_ORDER = ["playArea", "hand", "bag"] as const;

// rendering is synchronous, so lines are collected into a buffer by `capture`
let out: string[] = [];
let renderWidth = 120;
function emit(line = "") {
  out.push(line);
}
function capture(width: number, render: () => void): string[] {
  const [prevOut, prevWidth] = [out, renderWidth];
  out = [];
  renderWidth = width;
  try {
    render();
    return out;
  } finally {
    out = prevOut;
    renderWidth = prevWidth;
  }
}

export type RenderOpts = {
  /** whether to show the current player's private tile sets (e.g. their rack) */
  revealPrivate: boolean;
  /** width available, in columns, used to lay out wide boards */
  width: number;
  /**
   * The player looking at the screen, in networked games: their private tile sets are
   * shown whoever's turn it is, and no one else's are
   */
  viewer?: number;
};

/** Prints the basic state of the game */
export function display(s: State, revealPrivate = true, viewer?: number) {
  const width = process.stdout.columns || 120;
  for (const line of [
    ...renderTiles(s, { revealPrivate, width, viewer }),
    "",
    ...renderStatus(s),
  ]) {
    console.log(line);
  }
}

/** Lines showing the game's visible tile sets (boards, hands, bags) */
export function renderTiles(s: State, opts: Partial<RenderOpts> = {}) {
  return capture(opts.width ?? 120, () =>
    renderTileSets(s, opts.revealPrivate ?? true, opts.viewer),
  );
}

/** Lines showing scores, messages, problems, and choices */
export function renderStatus(s: State) {
  return capture(renderWidth, () => displayStatus(s));
}

/** Line showing the score, or every player's score with the current player highlighted */
export function renderScores(s: State) {
  return capture(renderWidth, () => displayScores(s))[0] ?? "";
}

/** Shows a tile set, with any set shown beside it (wordguess's marks) to its right */
function displayWithBeside(s: State, set: TileSet) {
  const beside = s.tileSets.find((b) => b.display?.beside === set.name);
  if (beside == null) {
    displayTileSet(set);
    return;
  }
  const left = capture(renderWidth, () => displayTileSet(set));
  const right = capture(renderWidth, () => displayTileSet(beside));
  const width = Math.max(
    0,
    ...left.map((line) => stripVTControlCharacters(line).length),
  );
  const gap = "  ";
  left.forEach((line, i) => {
    const pad = " ".repeat(width - stripVTControlCharacters(line).length);
    emit((line + pad + gap + (right[i] ?? "")).trimEnd());
  });
}

function renderTileSets(s: State, revealPrivate: boolean, viewer?: number) {
  const shownOwner = viewer ?? s.turn;
  for (const style of STYLE_ORDER) {
    const sets = s.tileSets.filter(
      (set) =>
        set.display?.style === style &&
        !set.display.beside &&
        (!set.display.private ||
          (revealPrivate && (set.owner == null || set.owner === shownOwner))),
    );
    // in multiplayer, group tile sets belonging to players (e.g. their words) under their name
    const owned = sets.filter(
      (set) => set.owner != null && !set.display?.private,
    );
    if (s.players && owned.length > 0) {
      for (const set of sets.filter((set) => !owned.includes(set))) {
        displayWithBeside(s, set);
      }
      s.players.forEach((player, i) => {
        emit("");
        emit(styleText("dim", say("display.words", { name: player.name })));
        const mine = owned.filter((set) => set.owner === i);
        mine.forEach((set) => displayTileSet(set));
        if (mine.length === 0) {
          emit(styleText("dim", t("message.emptyGrid")));
        }
      });
      continue;
    }
    sets.forEach((set) => displayWithBeside(s, set));
  }
}

function displayScores(s: State) {
  if (!s.players) {
    emit(styleText("bold", say("display.score", { score: s.score.value })));
    return;
  }
  emit(
    s.players
      .map((p, i) => {
        const text = say("display.playerScore", {
          name: p.name,
          score: p.score.value,
        });
        return i === s.turn && !s.over && !s.simultaneous
          ? styleText(["bold", "underline"], text)
          : text;
      })
      .join("   "),
  );
}

function displayStatus(s: State) {
  displayScores(s);
  for (const m of [...(s.messages ?? []), ...(s.announcements ?? [])]) {
    emit(styleText("green", t(m)));
  }
  for (const { label } of s.invalidities) {
    emit(styleText("red", t(label)));
  }
  (s.choices ?? []).forEach((choice, i) => {
    emit(`  ${styleText("bold", `${i + 1}`)}) ${t(choice.label)}`);
  });
  if (s.over) {
    emit(styleText("dim", t("message.typeExit")));
  }
}

export function displayTileSet(set: TileSet) {
  const d = set.display ?? {};
  if (d.countOnly) {
    emit(
      styleText(
        "dim",
        say("display.tileCount", {
          title: d.title ?? set.name,
          count: set.filledCount,
        }),
      ),
    );
    return;
  }
  if (!d.compact) {
    emit("");
  }
  if (d.title) {
    emit(styleText("dim", say("display.title", { title: d.title })));
  }

  const is2d = set.dimensions.length > 0 && !d.hideEmpty && !d.sorted;
  if (is2d) {
    if (set.dimensions.length > 2) {
      displayNd(set, d);
    } else {
      display2d(set, d);
    }
  } else {
    let tiles = d.hideEmpty
      ? set.tiles.filter((tile) => !tile.empty)
      : set.tiles;
    if (d.sorted) {
      tiles = [...tiles].sort((a, b) =>
        a.toString().localeCompare(b.toString()),
      );
    }
    const width = tileWidth(tiles, d);
    const perRow = set.dimensions[0] ?? Math.max(tiles.length, 1);
    for (let i = 0; i < tiles.length; i += perRow) {
      emit(renderRow(tiles.slice(i, i + perRow), width, d));
    }
    if (tiles.length === 0) {
      emit(styleText("dim", t("message.emptyGrid")));
    }
  }
}

/**
 * Displays a board of 3 or more dimensions as 2d slices (axis x across, axis y down),
 * one per combination of the remaining coordinates, wrapped to the terminal width.
 * When cropping, only slices near placed tiles are shown (or the center one if empty)
 */
function displayNd(set: TileSet, d: TileSetDisplay) {
  const sizes = set.dimensions;
  const [nx, ny] = sizes;
  const higher = sizes.slice(2);
  const filled = set.tiles.flatMap((tile, i) =>
    tile.empty ? [] : [coordsAt(set, i).slice(2)],
  );
  const ranges = higher.map((size, axis) => {
    if (!d.crop) {
      return [0, size - 1];
    }
    if (filled.length === 0) {
      const mid = Math.floor(size / 2);
      return [mid, mid];
    }
    const values = filled.map((c) => c[axis]);
    return [
      Math.max(0, Math.min(...values) - 1),
      Math.min(size - 1, Math.max(...values) + 1),
    ];
  });

  // every combination of the higher coordinates within range
  let combos: number[][] = [[]];
  for (const [lo, hi] of ranges) {
    combos = combos.flatMap((combo) =>
      Array.from({ length: hi - lo + 1 }).map((_, i) => [...combo, lo + i]),
    );
  }

  const width = Math.max(tileWidth(set.tiles, d), `${nx}`.length);
  // boxed tiles are drawn in brackets
  const cellWidth = width + (d.boxed ? 2 : 0);
  const labelWidth = `${ny}`.length;
  const sliceWidth = labelWidth + 1 + nx * (cellWidth + 1) - 1;
  const slices = combos.map((combo) => {
    const lines: [text: string, plainWidth: number][] = [];
    const title = combo.map((c, i) => `${ND_AXES[i + 2]}=${c + 1}`).join(" ");
    lines.push([styleText("bold", title), title.length]);
    const header =
      " ".repeat(labelWidth + 1) +
      Array.from({ length: nx })
        .map((_, x) =>
          `${x + 1}`.padStart(width + (d.boxed ? 1 : 0)).padEnd(cellWidth),
        )
        .join(" ");
    lines.push([styleText("dim", header), header.length]);
    for (let y = 0; y < ny; y++) {
      const tiles: Tile[] = [];
      for (let x = 0; x < nx; x++) {
        let index = x + y * nx;
        let stride = nx * ny;
        combo.forEach((c, i) => {
          index += c * stride;
          stride *= higher[i];
        });
        tiles.push(set.tiles[index]);
      }
      const label = `${y + 1}`.padStart(labelWidth);
      lines.push([
        styleText("dim", label) + " " + renderRow(tiles, width, d),
        sliceWidth,
      ]);
    }
    return lines;
  });

  const gap = 3;
  const columns = renderWidth;
  const perRow = Math.max(1, Math.floor((columns + gap) / (sliceWidth + gap)));
  for (let i = 0; i < slices.length; i += perRow) {
    const row = slices.slice(i, i + perRow);
    const height = Math.max(...row.map((lines) => lines.length));
    for (let line = 0; line < height; line++) {
      emit(
        row
          .map((lines) => {
            const [text, plain] = lines[line] ?? ["", 0];
            return text + " ".repeat(Math.max(0, sliceWidth - plain));
          })
          .join(" ".repeat(gap))
          .trimEnd(),
      );
    }
    emit("");
  }
}

function display2d(set: TileSet, d: TileSetDisplay) {
  let [minRow, maxRow, minCol, maxCol] = [0, set.height - 1, 0, set.width - 1];
  if (d.crop) {
    const filled = set.tiles.flatMap((tile, i) =>
      tile.empty ? [] : [set.coordsOf(i)],
    );
    if (filled.length === 0) {
      emit(styleText("dim", t("message.emptyGrid")));
      return;
    }
    // keep a cell of margin around the tiles, so there's room to see where to build
    minRow = Math.max(0, Math.min(...filled.map(([r]) => r)) - 1);
    maxRow = Math.min(set.height - 1, Math.max(...filled.map(([r]) => r)) + 1);
    minCol = Math.max(0, Math.min(...filled.map(([, c]) => c)) - 1);
    maxCol = Math.min(set.width - 1, Math.max(...filled.map(([, c]) => c)) + 1);
  }
  const width = tileWidth(set.tiles, d);
  const rowLabelWidth = `${maxRow + 1}`.length;
  const sep = d.underline ? "" : " ";
  const cellWidth = width + (d.boxed ? 2 : 0);

  if (d.coordinates) {
    const header = [];
    for (let c = minCol; c <= maxCol; c++) {
      header.push(columnLabel(c).padStart(cellWidth));
    }
    emit(styleText("dim", " ".repeat(rowLabelWidth + 1) + header.join(sep)));
  }
  for (let r = minRow; r <= maxRow; r++) {
    const tiles: Tile[] = [];
    for (let c = minCol; c <= maxCol; c++) {
      const tile = set.at(r, c);
      // the last row of a set may be short
      if (tile) {
        tiles.push(tile);
      }
    }
    const prefix = d.coordinates
      ? styleText("dim", `${r + 1}`.padStart(rowLabelWidth)) + " "
      : "";
    emit(prefix + renderRow(tiles, width, d));
  }
}

function tileText(tile: Tile, d: TileSetDisplay) {
  return `${tile.values.join("/").toUpperCase()}${d.score && !tile.empty ? subscript(tile.score) : ""}`;
}

function tileWidth(tiles: Tile[], d: TileSetDisplay) {
  return tiles.reduce((acc, cur) => Math.max(acc, tileText(cur, d).length), 1);
}

const COLOR_MAP = {
  1: ["bgCyanBright", "black"],
  2: ["bgBlue"],
  3: ["bgMagenta"],
  4: ["bgRed"],
  [TILE_COLOR.correct]: ["bgGreen", "black"],
  [TILE_COLOR.present]: ["bgYellow", "black"],
  [TILE_COLOR.absent]: ["bgGray"],
} as const satisfies Record<number, Parameters<typeof styleText>[0]>;

function colored(s: string, colors: number[]) {
  const formats = colors.flatMap((c) =>
    c in COLOR_MAP ? [...COLOR_MAP[c as keyof typeof COLOR_MAP]] : [],
  );
  return formats.length ? styleText(formats, s) : s;
}

function renderRow(tiles: Tile[], width: number, d: TileSetDisplay) {
  const render = (tile: Tile) => {
    const text =
      tile.empty && d.coordinates ? "·" : tile.empty ? "" : tileText(tile, d);
    const contents = d.leftAlign
      ? text.padEnd(width)
      : text.padStart(width, d.underline ? "_" : " ");
    return colored(d.boxed ? `[${contents}]` : contents, tile.colors);
  };
  return tiles.map(render).join(d.underline ? "" : " ");
}

const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";
const ZERO_CHAR_POINT = "0".charCodeAt(0);
function subscript(n: number) {
  return [...n.toString()]
    .map((char) => SUBSCRIPTS[char.charCodeAt(0) - ZERO_CHAR_POINT])
    .join("");
}
