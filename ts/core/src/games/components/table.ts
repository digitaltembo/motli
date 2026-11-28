import { Tile, TileSet } from "../../TileSet";
import { State } from "../../types";
import { refillHand } from "../../rules/grid/handRules";
import { getTileSet } from "../../rules/utils";
import { addScore, currentPlayers, perPlayerName } from "../../rules/turns";
import { Bonus } from "../../rules/grid/scoreStaged";
import { Component, lettersIn } from "../types";
import { GameBuilder } from "../builder";
import { TileSetIdentifier } from "../../rules/utils";
import { indexAt, shape } from "../../rules/grid/coords";
import { countRange } from "../definition";
import { ND_AXES } from "./boards";
import { makeBoard, PREMIUM_KIND } from "./boards";

export function component<P>(c: Component<P>): Component {
  return c as unknown as Component;
}

/** Total score of the (non-empty) tiles in a tile set */
export function tileValue(set?: TileSet) {
  return set?.tiles.reduce((acc, t) => acc + (t.empty ? 0 : t.score), 0) ?? 0;
}

/**
 * Refers to a tile set by name: one shared by everyone, or if each player has their own
 * (named `<name>:<player>`), the one belonging to whoever is playing
 */
export function setRef(g: GameBuilder, name: string): TileSetIdentifier {
  return g.tileSets.some((t) => t.name === name) ? name : currentPlayers(name);
}

/** One for each player, or just one for a game alone */
export function owners(players?: unknown[]): (number | undefined)[] {
  return players ? players.map((_, i) => i) : [undefined];
}

export const bag = component<{
  name: string;
  title: string;
  shuffle: boolean;
}>({
  name: "bag",
  section: "table",
  doc: "The tiles the game is played with, face down, to draw from",
  params: {
    name: { type: "string", default: "bag", doc: "Name of the tile set" },
    title: { type: "string", default: "bag", doc: "What it's called" },
    shuffle: {
      type: "boolean",
      default: false,
      doc: "Shuffle the tiles first (for games that take them in order)",
    },
  },
  build: (p, g) => {
    const b = g.tiles();
    b.name = p.name;
    if (p.shuffle) {
      b.shuffle();
    }
    b.display = { style: "bag", countOnly: true, title: p.title };
    g.addTileSet(b);
  },
});

/** What a bonus symbol on a board does */
type BonusSpec = Bonus & { label: string; kind: number };

const STANDARD_SYMBOLS: Record<string, BonusSpec> = {
  d: { letter: 2, label: "DL", kind: PREMIUM_KIND.doubleLetter },
  t: { letter: 3, label: "TL", kind: PREMIUM_KIND.tripleLetter },
  D: { word: 2, label: "DW", kind: PREMIUM_KIND.doubleWord },
  T: { word: 3, label: "TW", kind: PREMIUM_KIND.tripleWord },
};

/** Boards drawn here rather than in a game file, chosen by name as the layout */
const DRAWN_LAYOUTS: Record<
  string,
  {
    size: number;
    picture: string;
    mirror: boolean;
    bonuses: Record<string, BonusSpec>;
  }
> = {
  // an 11 by 11 board with bonus squares in diamonds around the center, and a quadruple
  // word square in each corner: the top left quarter, mirrored
  diamond: {
    size: 11,
    picture: ["Q....t", "....t.", "...t.D", "..t.D.", ".t.D.d", "t.D.dD"].join(
      "\n",
    ),
    mirror: true,
    bonuses: { Q: { word: 4, label: "QW", kind: PREMIUM_KIND.tripleWord } },
  },
};

export const board = component<{
  name: string;
  size: number;
  dimensions: number;
  layout: string;
  mirror: boolean;
  bonuses: Record<string, Partial<BonusSpec>>;
  start: "center" | "none";
  title: string;
  eachPlayer: boolean;
  crop: boolean;
}>({
  name: "board",
  section: "table",
  doc: "An empty board of cells to place tiles on, with bonus cells",
  params: {
    name: { type: "string", default: "board", doc: "Name of the tile set" },
    size: {
      type: "number",
      default: 15,
      doc: "Cells along each side (odd, for boards with a center); ignored for drawn layouts",
    },
    dimensions: {
      type: "number",
      default: 2,
      doc: "Number of dimensions: 2 for a flat board, 3 for a cube...",
    },
    layout: {
      type: "string",
      default: "none",
      doc: 'Bonus cells: "standard" (scaled to the board\'s size and dimensions), "alternate" (15 by 15 only), "diamond" (11 by 11 only, with quadruple word squares in the corners), "none", or drawn as text, a line per row, with "." for plain cells and bonus symbols (d t D T) elsewhere',
    },
    mirror: {
      type: "boolean",
      default: false,
      doc: "Whether a drawn layout is the top left quarter of the board (up to and including the middle), mirrored to make the rest",
    },
    bonuses: {
      type: "any",
      default: {},
      doc: "What bonus symbols do, added to or replacing the standard d (DL, letter x2), t (TL, letter x3), D (DW, word x2) and T (TW, word x3): e.g. {q: {letter: 4, label: QL, kind: 2}}. kind (1 to 4) is the color, and each kind does one thing",
    },
    start: {
      type: "choice",
      choices: ["center", "none"],
      default: "none",
      doc: "A cell the first word must cover",
    },
    title: { type: "string", default: "board", doc: "What it's called" },
    eachPlayer: {
      type: "boolean",
      default: false,
      doc: "Give each player their own (e.g. wordrush' grids)",
    },
    crop: {
      type: "boolean",
      default: false,
      doc: "Only show the part of the board in use",
    },
  },
  build: (p, g) => {
    const named = Object.prototype.hasOwnProperty.call(DRAWN_LAYOUTS, p.layout)
      ? DRAWN_LAYOUTS[p.layout]
      : undefined;
    if (named && (p.dimensions !== 2 || p.size !== named.size)) {
      throw new Error(
        `The ${p.layout} layout is for ${named.size} by ${named.size} boards`,
      );
    }
    const layout = named?.picture ?? p.layout;
    const symbols: Record<string, BonusSpec> = {
      ...STANDARD_SYMBOLS,
      ...named?.bonuses,
    };
    for (const [symbol, spec] of Object.entries(p.bonuses ?? {})) {
      if (symbol.length !== 1 || symbol === ".") {
        throw new Error(`Bonus symbols are single characters, not "${symbol}"`);
      }
      const merged = { ...symbols[symbol], ...spec } as BonusSpec;
      if (!(merged.kind >= 1 && merged.kind <= 4) || !merged.label) {
        throw new Error(
          `Bonus ${symbol} needs a label and a kind from 1 to 4 (its color)`,
        );
      }
      symbols[symbol] = merged;
    }
    const template = makeBoard({
      name: p.name,
      size: p.size,
      dimensions: p.dimensions,
      layout,
      mirror: named?.mirror ?? p.mirror,
      symbols: Object.fromEntries(
        Object.entries(symbols).map(([s, b]) => [s, b.kind]),
      ),
      title: p.title,
      crop: p.crop,
    });
    // what each kind of bonus cell on the board does
    const used = new Set(
      template.tiles.map((t) => t.colors[0]).filter(Boolean),
    );
    const effects: Record<number, Bonus> = {};
    const labels: Record<number, string> = {};
    const drawn = !["standard", "alternate", "none"].includes(layout);
    for (const [symbol, b] of Object.entries(symbols)) {
      const inUse =
        used.has(b.kind) &&
        (drawn ? layout.includes(symbol) : symbol in STANDARD_SYMBOLS);
      if (!inUse) {
        continue;
      }
      if (labels[b.kind] && labels[b.kind] !== b.label) {
        throw new Error(
          `Bonuses ${labels[b.kind]} and ${b.label} are both kind ${b.kind}; each kind does one thing`,
        );
      }
      effects[b.kind] = { letter: b.letter, word: b.word };
      labels[b.kind] = b.label;
    }
    g.provide(`bonuses:${p.name}`, effects);
    Object.assign(g.ui.bonusLabels, labels);
    const center = indexAt(
      template,
      shape(template).map((size) => Math.floor(size / 2)),
    );
    g.provide(`center:${p.name}`, center);
    if (p.start === "center") {
      g.provide(`start:${p.name}`, center);
    }
    for (const owner of p.eachPlayer ? owners(g.players) : [undefined]) {
      const b = template.clone();
      b.name = perPlayerName(p.name, owner);
      b.owner = owner;
      if (owner != null) {
        b.display = { ...b.display, private: true };
      }
      g.addTileSet(b);
    }
    if (Object.keys(labels).length) {
      g.describe(
        "table",
        `Bonus cells: ${Object.entries(labels)
          .sort(([a], [b]) => +a - +b)
          .map(([kind, label]) => {
            const e = effects[+kind];
            return `${label} ${[
              e.letter && e.letter !== 1 ? `letter x${e.letter}` : "",
              e.word && e.word !== 1 ? `word x${e.word}` : "",
            ]
              .filter(Boolean)
              .join(", ")}`;
          })
          .join("; ")} (only on the turn they're covered).`,
      );
    }
    if (p.dimensions > 2) {
      g.describe(
        "table",
        `The ${p.title} has ${p.dimensions} dimensions, ${ND_AXES.slice(0, p.dimensions).split("").join(", ")}; words run along any of them. Flat, it's shown as slices, x across and y down.`,
      );
    }
  },
});

export const rack = component<{
  name: string;
  size: number | null;
  deal: unknown;
  from: string;
  title: string;
  sorted: boolean;
}>({
  name: "rack",
  section: "table",
  doc: "Each player's tiles to play from",
  params: {
    name: { type: "string", default: "hand", doc: "Name of the tile set" },
    size: {
      type: "number",
      default: 7,
      doc: "How many tiles it holds; null for a hand that holds any number",
    },
    deal: {
      type: "any",
      default: null,
      doc: "Tiles drawn at the start (the size, by default), or by number of players, e.g. {1-4: 21, 5-6: 15, 7+: 11}",
    },
    from: { type: "string", default: "bag", doc: "Where tiles are drawn from" },
    title: { type: "string", default: "rack", doc: "What it's called" },
    sorted: {
      type: "boolean",
      default: false,
      doc: "Show the tiles in alphabetical order",
    },
  },
  build: (p, g) => {
    const source = g.tileSet(p.from);
    const players = g.players?.length ?? 1;
    const deal = dealFor(p.deal ?? p.size, players);
    const sets = owners(g.players).map((owner) => {
      const player = owner == null ? undefined : g.players?.[owner];
      const size = p.size ?? 0;
      const hand = p.size
        ? TileSet.empty(perPlayerName(p.name, owner), size)
        : new TileSet(perPlayerName(p.name, owner), []);
      hand.dimensions = p.size ? [size] : [];
      hand.owner = owner;
      hand.display = p.size
        ? {
            style: "hand",
            score: true,
            boxed: true,
            title: player ? `${player.name}'s ${p.title}` : p.title,
            private: player != null,
          }
        : {
            style: "hand",
            hideEmpty: true,
            sorted: p.sorted,
            title: p.title,
            private: player != null,
          };
      source.drawInto(hand, deal);
      return hand;
    });
    g.addTileSet(...sets);
    // what each player's is called, without their name, and how many it holds
    g.provide(`title:${p.name}`, p.title);
    g.provide(`size:${p.name}`, p.size);
    g.describe(
      "table",
      p.size
        ? `Each player has a ${p.title} of ${p.size} tiles.`
        : `Each player starts with ${deal} tiles in their ${p.title}.`,
    );
  },
});

/** What a set of tiles is called, as its component says, e.g. "rack" */
export function titleOf(g: GameBuilder, name: string) {
  return g.hasService(`title:${name}`)
    ? g.service<string>(`title:${name}`, name)
    : (g.tileSet(name).display?.title?.split(" (")[0] ?? name);
}

export const refill = component<{ rack: string; from: string }>({
  name: "refill",
  section: "then",
  doc: "Draw tiles to fill the rack back up",
  params: {
    rack: { type: "string", default: "hand", doc: "The rack" },
    from: { type: "string", default: "bag", doc: "Where tiles are drawn from" },
  },
  build: (p, g) => {
    const size = g.service<number | null>(`size:${p.rack}`, "refill");
    if (!size) {
      throw new Error(`${g.definition.id}: refill needs a rack with a size`);
    }
    g.rule("submit", refillHand(currentPlayers(p.rack), p.from, size));
    g.describe(
      "rules",
      `After each play, the ${titleOf(g, p.rack)} is refilled from the ${titleOf(g, p.from)}.`,
    );
  },
});

export const leftovers = component<{ rack: string }>({
  name: "leftovers",
  section: "end",
  doc: "When the game ends, the value of the tiles left in each player's rack is taken off their score",
  params: {
    rack: { type: "string", default: "hand", doc: "Players' racks" },
  },
  build: (p, g) => {
    g.onFinish((s: State) =>
      owners(g.players).reduce(
        (acc, owner) =>
          addScore(
            acc,
            -tileValue(getTileSet(acc, perPlayerName(p.rack, owner))),
            owner,
          ),
        s,
      ),
    );
    g.describe(
      "end",
      `When the game ends, the tiles left in each ${titleOf(g, p.rack)} count against its owner.`,
    );
  },
});

/** How many tiles to deal, given a number or counts by number of players */
function dealFor(deal: unknown, players: number): number {
  if (deal == null) {
    return 0;
  }
  if (typeof deal === "number") {
    return deal;
  }
  if (typeof deal === "object") {
    for (const [range, count] of Object.entries(
      deal as Record<string, number>,
    )) {
      const covers = countRange(range);
      if (!covers || typeof count !== "number") {
        throw new Error(
          `deal should map player counts (e.g. 1-4, 7+) to numbers of tiles`,
        );
      }
      if (players >= covers[0] && players <= covers[1]) {
        return count;
      }
    }
  }
  throw new Error(`deal doesn't say how many tiles ${players} players get`);
}

export const dealtGrid = component<{
  name: string;
  size: number;
  dimensions: number;
  qu: boolean;
  letters: string | null;
}>({
  name: "dealt-grid",
  section: "table",
  setBy: {
    kind: "letters",
    read: (text) => ({ letters: lettersIn(text) }),
    check: ({ letters = "" }, p) => {
      const cells = p.size ** p.dimensions;
      return letters.length === cells
        ? undefined
        : `should be ${cells} letters, one per tile, not ${letters.length}`;
    },
  },

  doc: "A square grid (or cube, or more dimensions) of tiles drawn at random from the tile set, face up. A grid with more cells than the tile set has tiles reuses them, as dice would",
  params: {
    name: { type: "string", default: "board", doc: "Name of the tile set" },
    size: { type: "number", default: 4, doc: "Tiles along each side" },
    dimensions: {
      type: "number",
      default: 2,
      doc: "Number of dimensions: 2 for a square grid, 3 for a cube...",
    },
    qu: {
      type: "boolean",
      default: true,
      doc: 'Turn "q" tiles into "qu", since a lone q is nearly unplayable',
    },
    letters: {
      type: "string",
      default: null,
      doc: "Specific letters, one per cell row by row, instead of random tiles (scored as the tile set scores them)",
    },
  },
  build: (p, g) => {
    const { size, dimensions } = p;
    if (dimensions < 2 || dimensions > 6 || size < 1) {
      throw new Error(
        "dealt-grid has 2 to 6 dimensions, and a size of 1 or more",
      );
    }
    const cells = size ** dimensions;
    if (cells > 4096) {
      throw new Error(`A ${size}^${dimensions} grid is too big`);
    }
    const tiles = g.tiles();
    let grid: TileSet;
    if (p.letters != null) {
      const letters = [...p.letters.toLowerCase().replace(/\s/g, "")];
      if (letters.length !== cells) {
        throw new Error(
          `dealt-grid letters should fill all ${cells} cells, not ${letters.length}`,
        );
      }
      const score = (l: string) =>
        tiles.tiles.find((t) => t.values[0] === l)?.score ?? 0;
      grid = new TileSet(
        p.name,
        letters.map((l) => new Tile([l], { score: score(l) })),
      );
    } else {
      // tiles are reused once they run out, as dice would be
      const all = tiles.clone();
      while (all.tiles.length < cells && tiles.tiles.length > 0) {
        all.tiles.push(...tiles.tiles.map((t) => t.clone()));
      }
      grid = all.selectRandom(p.name, cells);
    }
    if (p.qu) {
      grid.tiles = grid.tiles.map((t) =>
        t.values.length === 1 && t.values[0] === "q"
          ? new Tile(["qu"], { score: t.score })
          : t,
      );
    }
    grid.dimensions =
      dimensions === 2
        ? [size]
        : Array.from({ length: dimensions }, () => size);
    grid.display = { style: "hand", boxed: true };
    g.addTileSet(grid);
    g.describe(
      "table",
      `${Array.from({ length: dimensions }, () => size).join(" by ")} tiles are dealt face up${dimensions > 2 ? `, in ${dimensions} dimensions` : ""}.`,
    );
  },
});

export const pool = component<{ name: string; title: string }>({
  name: "pool",
  section: "table",
  doc: "Tiles face up in the middle of the table, for anyone to use",
  params: {
    name: { type: "string", default: "pool", doc: "Name of the tile set" },
    title: { type: "string", default: "pool", doc: "What it's called" },
  },
  build: (p, g) => {
    g.addTileSet(
      new TileSet(p.name, [], [], {
        style: "hand",
        hideEmpty: true,
        title: p.title,
      }),
    );
  },
});
