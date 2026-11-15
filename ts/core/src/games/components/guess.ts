import { random } from "../../random";
import { Dictionary, State } from "../../types";
import { Tile, TILE_COLOR, TileSet } from "../../TileSet";
import { submissionRule } from "../../rules/events";
import { addString } from "../../rules/enter/addString";
import { realWord } from "../../rules/validators/realWord";
import { requireStagedLength } from "../../rules/validators/requireStagedLength";
import { addMessages, getTileSet } from "../../rules/utils";
import { component } from "./table";
import { GameBuilder } from "../builder";
import { guesses } from "../../computer/finders";

/** Picks a random lowercase word of the given length that is in both dictionaries */
export function pickAnswer(
  dictionary: Dictionary,
  length: number,
  answers: Dictionary = dictionary,
): string {
  const pattern = new RegExp(`^[a-z]{${length}}$`);
  const candidates: string[] = [];
  for (const { word } of answers.allWords()) {
    if (pattern.test(word) && dictionary.contains(word)) {
      candidates.push(word);
    }
  }
  if (candidates.length === 0) {
    throw new Error(`No ${length} letter words available for an answer`);
  }
  return candidates[Math.floor(random() * candidates.length)];
}

/**
 * Colors a guess against the answer: correct letters first, then present letters
 * up to the number of unmatched copies of that letter in the answer
 */
export function evaluateGuess(guess: string, answer: string): number[] {
  const colors: number[] = Array.from({ length: guess.length }).map(
    () => TILE_COLOR.absent,
  );
  const unmatched: Record<string, number> = {};
  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === answer[i]) {
      colors[i] = TILE_COLOR.correct;
    } else {
      unmatched[answer[i]] = (unmatched[answer[i]] ?? 0) + 1;
    }
  }
  for (let i = 0; i < guess.length; i++) {
    if (colors[i] !== TILE_COLOR.correct && unmatched[guess[i]] > 0) {
      colors[i] = TILE_COLOR.present;
      unmatched[guess[i]]--;
    }
  }
  return colors;
}

const COLOR_RANK: Record<number, number> = {
  [TILE_COLOR.absent]: 1,
  [TILE_COLOR.present]: 2,
  [TILE_COLOR.correct]: 3,
};

type Secret = { length: number };
type Grid = { rows: number; length: number; board: string; keyboard: string };

export const secretWord = component<{ length: number; answer: string | null }>({
  name: "secret-word",
  section: "table",
  doc: "A word chosen at random and kept hidden, for players to guess",
  params: {
    length: { type: "number", default: 5, doc: "How many letters it has" },
    answer: {
      type: "string",
      default: null,
      doc: "A specific word, instead of a random one",
    },
  },
  build: (p, g) => {
    const word =
      p.answer?.toLowerCase() ?? pickAnswer(g.dictionary, p.length, g.answers);
    const answer = new TileSet(
      "answer",
      word.split("").map((l) => new Tile([l])),
    );
    answer.display = { style: "hidden" };
    g.addTileSet(answer);
    g.provide("secret", { length: word.length } satisfies Secret);
    g.describe("table", `A secret ${word.length}-letter word is chosen.`);
  },
});

export const guessGrid = component<{ rows: number; keyboard: string[] }>({
  name: "guess-grid",
  section: "table",
  doc: "Rows to write guesses of the secret word in, one per guess, and a keyboard showing what's known about each letter",
  params: {
    rows: { type: "number", default: 6, doc: "How many guesses there are" },
    keyboard: {
      type: "strings",
      default: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
      doc: "Rows of keys",
    },
  },
  build: (p, g) => {
    const { length } = g.service<Secret>("secret", "guess-grid");
    const board = TileSet.empty("board", length * p.rows);
    board.dimensions = [length];
    board.display = { style: "playArea", boxed: true };
    const width = Math.max(...p.keyboard.map((r) => r.length));
    const keyboard = new TileSet(
      "keyboard",
      p.keyboard.flatMap((row) => [
        ...row.split("").map((l) => new Tile([l])),
        ...Array.from({ length: width - row.length }).map(() => Tile.empty()),
      ]),
      [width],
      { style: "hand" },
    );
    g.addTileSet(board, keyboard);
    g.provide("guesses", {
      rows: p.rows,
      length,
      board: board.name,
      keyboard: keyboard.name,
    } satisfies Grid);
    g.describe("table", `There are ${p.rows} rows to guess it in.`);
  },
});

function gridOf(g: GameBuilder, by: string) {
  return g.service<Grid>("guesses", `${by} (which goes with guess-grid)`);
}

/** The letters of the guess being played */
function guessOf(s: State, grid: Grid) {
  const b = getTileSet(s, grid.board);
  const staged = s.staged?.[grid.board] ?? [];
  return b
    ? new TileSet(
        "guess",
        staged.map((i) => b.tiles[i]),
      )
    : undefined;
}

/** How many rows have been guessed in */
function rowsUsed(s: State, grid: Grid) {
  return Math.ceil((getTileSet(s, grid.board)?.filledCount ?? 0) / grid.length);
}

const secretOf = (s: State) => getTileSet(s, "answer")?.word() ?? "";

export const guess = component<Record<string, never>>({
  name: "guess",
  section: "make",
  doc: "Type a guess of the secret word into the next row of the guess grid",
  params: {},
  build: (_, g) => {
    const grid = gridOf(g, "guess");
    g.setPlayedWords((s) => {
      const word = guessOf(s, grid)?.word();
      return word ? [word] : [];
    });
    g.realWordsRule = realWord([(s: State) => guessOf(s, grid)]);
    g.rule(
      "enter",
      addString("guess", grid.keyboard, grid.board, {
        duplicate: true,
        replaceEmpties: true,
        searchOpts: { selectFirst: true },
      }),
    );
    g.rule("check", requireStagedLength(grid.board, grid.length));
    g.computerPlays((s) => guesses(s, grid.board, grid.length));
    g.describe("rules", `Type a ${grid.length}-letter guess.`);
  },
});

export const markLetters = component<Record<string, never>>({
  name: "mark-letters",
  section: "then",
  doc: "Mark each letter of a guess, and its key: right letter in the right place, in the secret word elsewhere, or not in it",
  params: {},
  build: (_, g) => {
    const grid = gridOf(g, "mark-letters");
    g.rule(
      "submit",
      submissionRule({
        id: "wordGuessFeedback",
        label: "rules.wordGuessFeedback",
        handle: (s: State) => {
          const b = getTileSet(s, grid.board);
          const k = getTileSet(s, grid.keyboard);
          const staged = s.staged?.[grid.board] ?? [];
          if (b == null || k == null) {
            return s;
          }
          const guessed = staged.map((i) => b.tiles[i]);
          const word = guessed.map((t) => t.values[0]).join("");
          const colors = evaluateGuess(word, secretOf(s));
          guessed.forEach((tile, i) => {
            tile.colors = [colors[i]];
            const key = k.tiles.find((t) => t.values[0] === tile.values[0]);
            if (
              key &&
              (COLOR_RANK[key.colors[0]] ?? 0) < COLOR_RANK[colors[i]]
            ) {
              key.colors = [colors[i]];
            }
          });
          return s;
        },
      }),
    );
    g.describe(
      "rules",
      "After each guess, its letters are marked: right letter in the right place, in the word but somewhere else, or not in the word.",
    );
  },
});

export const solved = component<Record<string, never>>({
  name: "solved",
  section: "end",
  doc: "The game ends when the secret word is guessed, scoring a point for each row left, and one for the row it was guessed in",
  params: {},
  build: (_, g) => {
    const grid = gridOf(g, "solved");
    g.afterPlay((s) => {
      const word = guessOf(s, grid)?.word();
      if (!word || word !== secretOf(s)) {
        return s;
      }
      const used = rowsUsed(s, grid);
      return addMessages(
        {
          ...s,
          over: true,
          score: s.score.addToBase(grid.rows + 1 - used),
        },
        {
          key: "message.wordGuessWon",
          opts: { guesses: `${used}`, max: `${grid.rows}` },
        },
      );
    });
    g.describe(
      "end",
      "Guessing the word wins, scoring a point for each guess you had left (counting the winning one).",
    );
  },
});

export const outOfGuesses = component<Record<string, never>>({
  name: "out-of-guesses",
  section: "end",
  doc: "The game ends, lost, when every row of the guess grid is used",
  params: {},
  build: (_, g) => {
    const grid = gridOf(g, "out-of-guesses");
    g.afterPlay((s) =>
      rowsUsed(s, grid) >= grid.rows
        ? addMessages(
            { ...s, over: true },
            { key: "message.wordGuessLost", opts: { answer: secretOf(s) } },
          )
        : s,
    );
    g.describe("end", `Running out of guesses loses.`);
  },
});
