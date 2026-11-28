import { random } from "../../random";
import { State } from "../../types";
import { lettersIn, wordsIn } from "../types";
import { Tile, TILE_COLOR, TileSet } from "../../TileSet";
import { enterRule, submissionRule, validationRule } from "../../rules/events";
import { addScore } from "../../rules/turns";
import { parsePosition } from "../../rules/grid/coords";
import {
  addMessages,
  addValidationErrors,
  getTileSet,
  getVar,
  setVar,
} from "../../rules/utils";
import { GameBuilder } from "../builder";
import { component } from "./table";
import { hiddenWordMarks } from "../../computer/finders";

type Hidden = { word: string; cells: number[] };

/** The directions words can run in, as [dRow, dCol]: forwards first, then backwards */
const FORWARDS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1],
] as const;
const BACKWARDS = FORWARDS.map(([r, c]) => [-r, -c] as const);

/**
 * Hides each word in a grid of the given size, in any of the directions (by default all 8),
 * letting words cross where their letters agree
 * @returns the letters of the grid ("" where empty) and where each word went; words that
 * couldn't be fit are left out
 */
export function hideWords(
  words: string[],
  size: number,
  attempts = 500,
  directions: readonly (readonly [number, number])[] = [
    ...FORWARDS,
    ...BACKWARDS,
  ],
): { grid: string[]; hidden: Hidden[] } {
  const grid: string[] = Array.from({ length: size * size }).map(() => "");
  const hidden: Hidden[] = [];
  for (const word of [...words].sort((a, b) => b.length - a.length)) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const [dRow, dCol] = directions[Math.floor(random() * directions.length)];
      const row = Math.floor(random() * size);
      const col = Math.floor(random() * size);
      const cells: number[] = [];
      for (let i = 0; i < word.length; i++) {
        const r = row + dRow * i;
        const c = col + dCol * i;
        if (r < 0 || c < 0 || r >= size || c >= size) {
          break;
        }
        const index = r * size + c;
        if (grid[index] !== "" && grid[index] !== word[i]) {
          break;
        }
        cells.push(index);
      }
      if (cells.length === word.length) {
        cells.forEach((index, i) => (grid[index] = word[i]));
        hidden.push({ word, cells });
        break;
      }
    }
  }
  return { grid, hidden };
}

/** Every place a word reads in a grid of letters, in any of the directions */
export function findWord(
  grid: string[],
  size: number,
  word: string,
  directions: readonly (readonly [number, number])[],
): number[][] {
  const found: number[][] = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      for (const [dRow, dCol] of directions) {
        const cells: number[] = [];
        for (let i = 0; i < word.length; i++) {
          const r = row + dRow * i;
          const c = col + dCol * i;
          if (r < 0 || c < 0 || r >= size || c >= size) break;
          if (grid[r * size + c] !== word[i]) break;
          cells.push(r * size + c);
        }
        if (cells.length === word.length) {
          found.push(cells);
        }
      }
    }
  }
  // a word that reads the same backwards is found twice in the same cells
  const seen = new Set<string>();
  return found.filter((cells) => {
    const key = [...cells].sort((a, b) => a - b).join(",");
    return !seen.has(key) && !!seen.add(key);
  });
}

/** The directions words run in, by the game's parameters */
function directionsFor(p: { diagonals: boolean; backwards: boolean }) {
  const forwards = FORWARDS.filter(
    ([r, c]) => p.diagonals || r === 0 || c === 0,
  );
  return [
    ...forwards,
    ...(p.backwards ? forwards.map(([r, c]) => [-r, -c] as const) : []),
  ];
}

function pickWords(
  g: GameBuilder,
  count: number,
  minLength: number,
  maxLength: number,
) {
  const pattern = new RegExp(`^[a-z]{${minLength},${maxLength}}$`);
  const candidates: string[] = [];
  for (const { word } of g.answers.allWords()) {
    if (
      pattern.test(word) &&
      (g.answers === g.dictionary || g.dictionary.contains(word))
    ) {
      candidates.push(word);
    }
  }
  const picked: string[] = [];
  for (let i = 0; i < count * 50 && picked.length < count; i++) {
    const word = candidates[Math.floor(random() * candidates.length)];
    if (
      word &&
      !picked.some(
        (p) =>
          p.includes(word) ||
          word.includes(p) ||
          p.includes([...word].reverse().join("")),
      )
    ) {
      picked.push(word);
    }
  }
  return picked;
}

export const hiddenWords = component<{
  size: number;
  count: number;
  minLength: number;
  maxLength: number;
  diagonals: boolean;
  backwards: boolean;
  words: string[] | null;
  grid: string | null;
}>({
  name: "hidden-words",
  section: "table",
  setBy: {
    kind: "words and grid",
    read: (text) => {
      const [first = "", ...rows] = text.split(/\r?\n/);
      return { words: wordsIn(first), grid: lettersIn(rows.join("")) };
    },
    words: (set) => set.words ?? [],
    check: ({ words = [], grid = "" }, p) => {
      const size = Math.min(p.size, 26);
      if (words.length === 0) {
        return "should start with a line of the words to find";
      }
      if (grid.length !== size * size) {
        return `the grid should be ${size} rows of ${size} letters (${size * size} in all), not ${grid.length} letters`;
      }
      if (!/^[a-z]+$/.test(grid)) {
        return "the grid should be only letters";
      }
      const directions = directionsFor(p);
      const where = (w: string) =>
        findWord([...grid], size, w, directions).length;
      const missing = words.filter((w) => where(w) === 0);
      if (missing.length) {
        return `${missing.join(", ")} ${missing.length === 1 ? "isn't" : "aren't"} in the grid (across, down${p.diagonals ? ", diagonally" : ""}${p.backwards ? " or backwards" : ""})`;
      }
      const twice = words.filter((w) => where(w) > 1);
      return twice.length
        ? `${twice.join(", ")} ${twice.length === 1 ? "is" : "are"} in the grid more than once`
        : undefined;
    },
  },

  doc: "A grid of letters with words hidden in it, and the list of words to find",
  params: {
    size: {
      type: "number",
      default: 12,
      doc: "Width and height of the grid (at most 26)",
    },
    count: { type: "number", default: 10, doc: "How many words to hide" },
    minLength: { type: "number", default: 4, doc: "Shortest hidden word" },
    maxLength: { type: "number", default: 8, doc: "Longest hidden word" },
    diagonals: {
      type: "boolean",
      default: true,
      doc: "Whether words can run diagonally",
    },
    backwards: {
      type: "boolean",
      default: true,
      doc: "Whether words can run backwards",
    },
    words: {
      type: "strings",
      default: null,
      doc: "Specific words to hide, instead of random ones",
    },
    grid: {
      type: "string",
      default: null,
      doc: "The whole grid, its letters row by row, instead of filling it in around the words; the words must each be in it once",
    },
  },
  build: (p, g) => {
    const size = Math.min(p.size, 26);
    const words =
      p.words?.map((w) => w.toLowerCase()) ??
      pickWords(g, p.count, p.minLength, Math.min(p.maxLength, size));
    const directions = directionsFor(p);
    const placed =
      p.grid != null
        ? foundWords(p.grid, size, words, directions)
        : hideWords(words, size, 500, directions);
    const filler = g.tiles().tiles.filter((t) => !t.empty && t.values[0]);
    const grid = new TileSet(
      "grid",
      placed.grid.map(
        (letter) =>
          new Tile([
            letter ||
              filler[Math.floor(random() * filler.length)]?.values[0] ||
              "e",
          ]),
      ),
      [size],
      { style: "playArea", coordinates: true, title: "grid" },
    );
    const list = new TileSet(
      "list",
      [...placed.hidden]
        .sort((a, b) => a.word.localeCompare(b.word))
        .map((h) => new Tile([h.word])),
      [5],
      { style: "hand", title: "find these words", leftAlign: true },
    );
    g.addTileSet(grid, list);
    g.ui.findList = list.name;
    g.provide("hidden", placed.hidden);
    g.provide("solutions", () => placed.hidden.map((h) => h.word));
    // ending early reveals the rest
    g.onFinish((s) => {
      const found = g.found(s);
      for (const h of placed.hidden.filter((h) => !found.includes(h.word))) {
        mark(s, h, TILE_COLOR.present);
      }
      return s;
    });
    g.describe(
      "table",
      `The listed words are hidden in the grid: across, down${p.diagonals ? ", diagonally" : ""}${p.backwards ? ", or backwards" : ""}.`,
    );
  },
});

/** Where words are in a grid given whole, which they must each be in */
function foundWords(
  letters: string,
  size: number,
  words: string[],
  directions: readonly (readonly [number, number])[],
): { grid: string[]; hidden: Hidden[] } {
  const grid = [...letters.toLowerCase().replace(/\s/g, "")];
  if (grid.length !== size * size) {
    throw new Error(
      `hidden-words grid should be ${size * size} letters, not ${grid.length}`,
    );
  }
  const hidden = words.map((word) => {
    const [cells] = findWord(grid, size, word, directions);
    if (cells == null) {
      throw new Error(`hidden-words: ${word} isn't in the grid`);
    }
    return { word, cells };
  });
  return { grid, hidden };
}

/** Colors a hidden word's cells, and its entry in the list */
function mark(s: State, h: Hidden, color: number) {
  const grid = getTileSet(s, "grid");
  const list = getTileSet(s, "list");
  for (const i of h.cells) {
    if (grid) {
      grid.tiles[i] = new Tile(grid.tiles[i].values, { colors: [color] });
    }
  }
  if (list) {
    list.tiles = list.tiles.map((t) =>
      t.values[0] === h.word ? new Tile(t.values, { colors: [color] }) : t,
    );
  }
}

const SELECTION = "selection";

/** The cells marked by the play being made */
const selectionOf = (s: State) => getVar<number[]>(s, SELECTION, []);

export const markLine = component<Record<string, never>>({
  name: "mark-line",
  section: "make",
  doc: "Mark a straight line of letters in a grid (across, down or diagonally) by typing the cells it starts and ends at",
  params: {},
  build: (_, g) => {
    g.ui.mode = "select";
    // the word marked: a hidden word reads the same marked either way
    g.setPlayedWords((s) => {
      const grid = getTileSet(s, "grid");
      const cells = selectionOf(s);
      if (grid == null || cells.length === 0) {
        return [];
      }
      const hidden = g.hasService("hidden")
        ? hiddenAt(g, cells, "mark-line")
        : undefined;
      return [
        hidden?.word ?? cells.map((i) => grid.tiles[i].values[0]).join(""),
      ];
    });
    g.rule(
      "enter",
      enterRule({
        id: "markLine",
        label: "rules.findWord",
        handle: (s: State, from?: string, to?: string) => {
          const grid = getTileSet(s, "grid");
          const start = from ? parsePosition(from) : null;
          const end = to ? parsePosition(to) : null;
          if (grid == null) {
            return addValidationErrors(s, { label: "invalid.invalidTileSet" });
          }
          if (start == null || end == null) {
            return addValidationErrors(s, { label: "invalid.selectionFormat" });
          }
          const dRow = end.row - start.row;
          const dCol = end.col - start.col;
          const length = Math.max(Math.abs(dRow), Math.abs(dCol)) + 1;
          if (
            (dRow !== 0 && dCol !== 0 && Math.abs(dRow) !== Math.abs(dCol)) ||
            length < 2
          ) {
            return addValidationErrors(s, { label: "invalid.notStraight" });
          }
          const cells: number[] = [];
          for (let i = 0; i < length; i++) {
            const index = grid.indexOf(
              start.row + Math.sign(dRow) * i,
              start.col + Math.sign(dCol) * i,
            );
            if (index < 0) {
              return addValidationErrors(s, { label: "invalid.offBoard" });
            }
            cells.push(index);
          }
          return setVar(s, SELECTION, cells);
        },
      }),
    );
    g.computerPlays((s) => hiddenWordMarks(s, "grid", "list"));
    g.rule(
      "after",
      submissionRule({
        id: "clearSelection",
        label: "rules.clearSelection",
        handle: (s: State) => setVar(s, SELECTION, []),
      }),
    );
    g.describe(
      "rules",
      "Mark a word by typing the cells of its first and last letters, e.g. '3c 3h' (row 3, columns c to h).",
    );
  },
});

/** The hidden word the marked cells cover, forwards or backwards */
function hiddenAt(g: GameBuilder, cells: number[], by: string) {
  return g
    .service<Hidden[]>("hidden", `${by} (which goes with hidden-words)`)
    .find(
      (h) =>
        h.cells.length === cells.length &&
        (h.cells.every((c, i) => c === cells[i]) ||
          h.cells.every((c, i) => c === cells[cells.length - 1 - i])),
    );
}

export const hiddenWord = component<Record<string, never>>({
  name: "hidden-word",
  section: "check",
  doc: "A marked line must be one of the words hidden in the grid",
  params: {},
  build: (_, g) => {
    g.rule(
      "check",
      validationRule({
        id: "hiddenWord",
        label: "rules.hiddenWord",
        handle: (s: State) =>
          hiddenAt(g, selectionOf(s), "hidden-word")
            ? s
            : addValidationErrors(s, {
                label: {
                  key: "invalid.notHiddenWord",
                  opts: { letters: g.played(s).join("") },
                },
              }),
      }),
    );
  },
});

export const perWord = component<{ points: number }>({
  name: "per-word",
  section: "score",
  doc: "Every word scores the same",
  params: {
    points: { type: "number", default: 1, doc: "Points for each word" },
  },
  build: (p, g) => {
    g.rule(
      "submit",
      submissionRule({
        id: "perWord",
        label: "rules.perWord",
        handle: (s: State) => addScore(s, p.points * g.played(s).length),
      }),
    );
    g.describe(
      "rules",
      `Each word scores ${p.points} point${p.points === 1 ? "" : "s"}.`,
    );
  },
});

export const markFound = component<Record<string, never>>({
  name: "mark-found",
  section: "then",
  doc: "Color a found hidden word in the grid and the list",
  params: {},
  build: (_, g) => {
    g.tracksWords = true;
    g.rule(
      "submit",
      submissionRule({
        id: "markFound",
        label: "rules.markFound",
        handle: (s: State) => {
          const h = hiddenAt(g, selectionOf(s), "mark-found");
          if (h == null) {
            return s;
          }
          mark(s, h, TILE_COLOR.correct);
          return addMessages(s, {
            key: "message.foundHidden",
            opts: {
              word: h.word,
              count: `${g.found(s).length}`,
              total: `${g.service<Hidden[]>("hidden", "mark-found").length}`,
            },
          });
        },
      }),
    );
  },
});

export const startHint = component<Record<string, never>>({
  name: "start-hint",
  section: "anytime",
  doc: "/hint: highlight the first letter of a hidden word not yet found",
  params: {},
  build: (_, g) => {
    g.command(
      "hint",
      { doc: "highlight the first letter of a word you haven't found" },
      (s) => {
        const grid = getTileSet(s, "grid");
        const found = g.found(s);
        const next = g
          .service<Hidden[]>("hidden", "start-hint")
          .find((h) => !found.includes(h.word));
        if (grid == null || next == null) {
          return s;
        }
        const first = next.cells[0];
        grid.tiles[first] = new Tile(grid.tiles[first].values, {
          colors: [TILE_COLOR.present],
        });
        return addMessages(s, {
          key: "message.wordSearchHint",
          opts: { word: next.word },
        });
      },
    );
  },
});
