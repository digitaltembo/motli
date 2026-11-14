import { random } from "../random";
import { Dictionary, Score, State } from "../types";
import { Tile, TILE_COLOR, TileSet } from "../TileSet";
import { commandRule, enterRule } from "../rules/events";
import { parsePosition } from "../rules/grid/coords";
import { addMessages, addValidationErrors, getTileSet } from "../rules/utils";

export type WordSearchOpts = {
  /** Width and height of the grid (at most 26, since columns are lettered) */
  size: number;
  /** Number of words to hide */
  wordCount: number;
  minLength: number;
  maxLength: number;
  /** Dictionary of common words to pick hidden words from (must also be in the main dictionary) */
  answers: Dictionary;
  /** Hide specific words instead of random ones */
  words: string[];
  /** Clock, for testing */
  now: () => number;
};

/** The 8 directions words can run in, as [dRow, dCol] */
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1],
  [0, -1],
  [-1, 0],
  [-1, -1],
  [1, -1],
] as const;

type Hidden = { word: string; cells: number[]; found: boolean };

/**
 * Hides each word in a grid of the given size, in any of the 8 directions, letting words
 * cross where their letters agree
 * @returns the letters of the grid ("" where empty) and where each word went; words that
 * couldn't be fit are left out
 */
export function hideWords(
  words: string[],
  size: number,
  attempts = 500,
): { grid: string[]; hidden: { word: string; cells: number[] }[] } {
  const grid: string[] = Array.from({ length: size * size }).map(() => "");
  const hidden: { word: string; cells: number[] }[] = [];
  // place longer words first, while there's more room
  for (const word of [...words].sort((a, b) => b.length - a.length)) {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const [dRow, dCol] = DIRECTIONS[Math.floor(random() * DIRECTIONS.length)];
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

function pickWords(
  dictionary: Dictionary,
  answers: Dictionary,
  count: number,
  minLength: number,
  maxLength: number,
) {
  const pattern = new RegExp(`^[a-z]{${minLength},${maxLength}}$`);
  const candidates: string[] = [];
  for (const { word } of answers.allWords()) {
    if (
      pattern.test(word) &&
      (answers === dictionary || dictionary.contains(word))
    ) {
      candidates.push(word);
    }
  }
  const picked: string[] = [];
  for (let i = 0; i < count * 50 && picked.length < count; i++) {
    const word = candidates[Math.floor(random() * candidates.length)];
    // avoid words hiding inside each other, which would make finds ambiguous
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

/**
 * Word search: words from the list are hidden in the grid, across, down, diagonally, and
 * backwards. Mark a word you've found by typing the cells of its first and last letters,
 * e.g. "3c 3h" (row 3 column c through row 3 column h)
 */
export function wordSearch(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<WordSearchOpts> = {},
): State {
  const size = Math.min(opts.size ?? 12, 26);
  const now = opts.now ?? Date.now;
  const words =
    opts.words?.map((w) => w.toLowerCase()) ??
    pickWords(
      dictionary,
      opts.answers ?? dictionary,
      opts.wordCount ?? 10,
      opts.minLength ?? 4,
      Math.min(opts.maxLength ?? 8, size),
    );
  const placed = hideWords(words, size);
  const hidden: Hidden[] = placed.hidden.map((h) => ({ ...h, found: false }));

  // fill the gaps with letters drawn in proportion to the tile set
  const filler = tiles.tiles.filter((t) => !t.empty && t.values[0]);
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
    [...hidden]
      .sort((a, b) => a.word.localeCompare(b.word))
      .map((h) => new Tile([h.word])),
    [5],
    { style: "hand", title: "find these words", leftAlign: true },
  );

  const startTime = now();
  const markFound = (s: State, h: Hidden, color: number) => {
    const g = getTileSet(s, grid.name);
    const l = getTileSet(s, list.name);
    for (const i of h.cells) {
      if (g) {
        g.tiles[i] = new Tile(g.tiles[i].values, { colors: [color] });
      }
    }
    if (l) {
      l.tiles = l.tiles.map((t) =>
        t.values[0] === h.word ? new Tile(t.values, { colors: [color] }) : t,
      );
    }
  };

  const find = enterRule({
    id: "findWord",
    label: "rules.findWord",
    handle: (s: State, from?: string, to?: string) => {
      const g = getTileSet(s, grid.name);
      const start = from ? parsePosition(from) : null;
      const end = to ? parsePosition(to) : null;
      if (g == null) {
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
        const index = g.indexOf(
          start.row + Math.sign(dRow) * i,
          start.col + Math.sign(dCol) * i,
        );
        if (index < 0) {
          return addValidationErrors(s, { label: "invalid.offBoard" });
        }
        cells.push(index);
      }
      const letters = cells.map((i) => g.tiles[i].values[0]).join("");
      const sameCells = (h: Hidden) =>
        h.cells.length === cells.length &&
        (h.cells.every((c, i) => c === cells[i]) ||
          h.cells.every((c, i) => c === cells[cells.length - 1 - i]));
      const match = hidden.find(sameCells);
      if (match == null) {
        return addValidationErrors(s, {
          label: { key: "invalid.notHiddenWord", opts: { letters } },
        });
      }
      if (match.found) {
        return addValidationErrors(s, {
          label: { key: "invalid.alreadyFound", opts: { word: match.word } },
        });
      }
      match.found = true;
      markFound(s, match, TILE_COLOR.correct);
      s = addMessages(
        { ...s, score: s.score.addToBase(1) },
        {
          key: "message.foundHidden",
          opts: {
            word: match.word,
            count: `${hidden.filter((h) => h.found).length}`,
            total: `${hidden.length}`,
          },
        },
      );
      if (hidden.every((h) => h.found)) {
        const seconds = Math.round((now() - startTime) / 1000);
        return addMessages(
          { ...s, over: true },
          {
            key: "message.foundAllHidden",
            opts: {
              time: `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`,
            },
          },
        );
      }
      return s;
    },
  });

  return {
    game: "word-search",
    tileSets: [grid, list],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    rules: [
      find,
      commandRule("hint")({
        id: "wordSearchHint",
        label: "rules.wordSearchHint",
        // highlights the first letter of a word that hasn't been found yet
        handle: (s: State) => {
          const g = getTileSet(s, grid.name);
          const next = hidden.find((h) => !h.found);
          if (g == null || next == null) {
            return s;
          }
          const first = next.cells[0];
          g.tiles[first] = new Tile(g.tiles[first].values, {
            colors: [TILE_COLOR.present],
          });
          return addMessages(s, {
            key: "message.wordSearchHint",
            opts: { word: next.word },
          });
        },
      }),
      commandRule("end")({
        id: "wordSearchEnd",
        label: "rules.wordSearchEnd",
        // reveals the words that weren't found
        handle: (s: State) => {
          for (const h of hidden.filter((h) => !h.found)) {
            markFound(s, h, TILE_COLOR.present);
          }
          return addMessages(
            { ...s, over: true },
            {
              key: "message.wordSearchOver",
              opts: {
                count: `${hidden.filter((h) => h.found).length}`,
                total: `${hidden.length}`,
              },
            },
          );
        },
      }),
    ],
  };
}
