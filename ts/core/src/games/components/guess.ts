import { random } from "../../random";
import { Dictionary, State } from "../../types";
import { wordsIn } from "../types";
import { Tile, TILE_COLOR, TileSet } from "../../TileSet";
import { enterRule, submissionRule } from "../../rules/events";
import { addString } from "../../rules/enter/addString";
import { realWord } from "../../rules/validators/realWord";
import { requireStagedLength } from "../../rules/validators/requireStagedLength";
import { addMessages, getTileSet } from "../../rules/utils";
import { component } from "./table";
import { GameBuilder } from "../builder";
import { guessesAcross } from "../../computer/finders";

/** Picks a random lowercase word of the given length that is in both dictionaries */
export function pickAnswer(
  dictionary: Dictionary,
  length: number,
  answers: Dictionary = dictionary,
): string {
  return pickAnswers(dictionary, length, 1, answers)[0];
}

/** Picks `count` different random words, as pickAnswer does */
export function pickAnswers(
  dictionary: Dictionary,
  length: number,
  count: number,
  answers: Dictionary = dictionary,
): string[] {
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
  if (candidates.length < count) {
    throw new Error(
      `Only ${candidates.length} ${length} letter words available, for ${count} answers`,
    );
  }
  // a partial shuffle: the first `count` candidates end up a random pick of them all
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (candidates.length - i));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  return candidates.slice(0, count);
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

/**
 * How a guess's marks are told, given each letter's: every letter's own, or only how many
 * are in the right place and how many in the word elsewhere (as that many of each color,
 * right places first, the rest unmarked)
 */
export type MarkStyle = "letters" | "counts";

/** The marks of a guess as counts: right places first, then letters elsewhere, then none */
export function markCounts(colors: number[]): number[] {
  const count = (c: number) => colors.filter((x) => x === c).length;
  return [
    ...Array<number>(count(TILE_COLOR.correct)).fill(TILE_COLOR.correct),
    ...Array<number>(count(TILE_COLOR.present)).fill(TILE_COLOR.present),
    ...Array<number>(count(TILE_COLOR.absent)).fill(0),
  ];
}

/** How far along a color is, for keys: unknown, not in the word, elsewhere, right there */
const COLOR_RANK: Record<number, number> = {
  [TILE_COLOR.absent]: 1,
  [TILE_COLOR.present]: 2,
  [TILE_COLOR.correct]: 3,
};
const rankOf = (color: number | undefined) => COLOR_RANK[color ?? 0] ?? 0;

/** The hidden tile sets holding the secret words, one per word */
type Secret = { length: number; answers: string[] };
/** Each secret word's board, and the keyboard they share */
type Grid = {
  rows: number;
  length: number;
  boards: { board: string; answer: string }[];
  keyboard: string;
};

/** Names for the n-th of several sets ("board", or "board-1", "board-2", ...) */
const numbered = (name: string, count: number) =>
  count === 1
    ? [name]
    : Array.from({ length: count }, (_, i) => `${name}-${i + 1}`);

export const secretWord = component<{
  length: number;
  count: number;
  answer: string | null;
  answers: string[] | null;
}>({
  name: "secret-word",
  section: "table",
  setBy: {
    kind: "words",
    read: (text) => ({ answers: wordsIn(text) }),
    words: (set) => set.answers ?? [],
    check: ({ answers = [] }, p) => {
      if (answers.length !== p.count) {
        return p.count === 1
          ? `should be 1 word, not ${answers.length}`
          : `should be ${p.count} words, not ${answers.length}`;
      }
      const wrong = answers.filter((w) => w.length !== p.length);
      return wrong.length
        ? `${wrong.join(", ")} should have ${p.length} letters`
        : undefined;
    },
  },

  doc: "Words chosen at random and kept hidden, for players to guess (one, or several to guess all at once)",
  params: {
    length: { type: "number", default: 5, doc: "How many letters each has" },
    count: {
      type: "number",
      default: 1,
      doc: "How many words there are, each guessed on its own board",
    },
    answer: {
      type: "string",
      default: null,
      doc: "A specific word, instead of a random one",
    },
    answers: {
      type: "strings",
      default: null,
      doc: "Specific words, instead of random ones (setting how many there are)",
    },
  },
  build: (p, g) => {
    const given = p.answers ?? (p.answer != null ? [p.answer] : null);
    const words =
      given?.map((w) => w.toLowerCase()) ??
      pickAnswers(g.dictionary, p.length, Math.max(1, p.count), g.answers);
    const length = words[0].length;
    if (words.some((w) => w.length !== length)) {
      throw new Error(
        `secret-word answers should all be the same length: ${words.join(", ")}`,
      );
    }
    const names = numbered("answer", words.length);
    words.forEach((word, i) => {
      const answer = new TileSet(
        names[i],
        word.split("").map((l) => new Tile([l])),
      );
      answer.display = { style: "hidden" };
      g.addTileSet(answer);
    });
    g.provide("secret", { length, answers: names } satisfies Secret);
    g.describe(
      "table",
      words.length === 1
        ? `A secret ${length}-letter word is chosen.`
        : `${words.length} secret ${length}-letter words are chosen.`,
    );
  },
});

export const guessGrid = component<{ rows: number; keyboard: string[] }>({
  name: "guess-grid",
  section: "table",
  doc: "Rows to write guesses of the secret word in, one per guess (a board of them per word, when there are several), and a keyboard showing what's known about each letter",
  params: {
    rows: { type: "number", default: 6, doc: "How many guesses there are" },
    keyboard: {
      type: "strings",
      default: ["qwertyuiop", "asdfghjkl", "zxcvbnm"],
      doc: "Rows of keys",
    },
  },
  build: (p, g) => {
    const { length, answers } = g.service<Secret>("secret", "guess-grid");
    const names = numbered("board", answers.length);
    const boards = names.map((name) => {
      const board = TileSet.empty(name, length * p.rows);
      board.dimensions = [length];
      board.display = { style: "playArea", boxed: true };
      return board;
    });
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
    g.addTileSet(...boards, keyboard);
    g.provide("guesses", {
      rows: p.rows,
      length,
      boards: names.map((board, i) => ({ board, answer: answers[i] })),
      keyboard: keyboard.name,
    } satisfies Grid);
    g.describe(
      "table",
      answers.length === 1
        ? `There are ${p.rows} rows to guess it in.`
        : `Each word has a board of ${p.rows} rows to guess it in, and every guess goes on each board not yet solved.`,
    );
  },
});

function gridOf(g: GameBuilder, by: string) {
  return g.service<Grid>("guesses", `${by} (which goes with guess-grid)`);
}

const answerOf = (s: State, answer: string) =>
  getTileSet(s, answer)?.word() ?? "";

/** The words guessed in a board's filled rows */
function rowWords(s: State, grid: Grid, board: string) {
  const b = getTileSet(s, board);
  const words: string[] = [];
  for (let row = 0; b && row < grid.rows; row++) {
    const tiles = b.tiles.slice(row * grid.length, (row + 1) * grid.length);
    if (tiles.some((t) => t.empty)) {
      break;
    }
    words.push(tiles.map((t) => t.values[0]).join(""));
  }
  return words;
}

/** Which row (counting from 1) a board's word was guessed in, if it has been */
function solvedIn(s: State, grid: Grid, i: number) {
  const { board, answer } = grid.boards[i];
  const row = rowWords(s, grid, board).indexOf(answerOf(s, answer));
  return row < 0 ? undefined : row + 1;
}

/** The set beside a board that shows only how many of each guess's letters are right */
export function marksBeside(s: State, board: string) {
  return s.tileSets.find((set) => set.display?.beside === board);
}

/** The boards whose words haven't been guessed yet */
function unsolved(s: State, grid: Grid) {
  return grid.boards.filter((_, i) => solvedIn(s, grid, i) == null);
}

/**
 * The board the guess being played is checked on: the first it was typed on (the same
 * guess goes on all those not yet solved), or else the first not yet solved
 */
function guessBoard(s: State, grid: Grid) {
  const name =
    grid.boards.find((b) => s.staged?.[b.board]?.length)?.board ??
    unsolved(s, grid)[0]?.board;
  return name ? getTileSet(s, name) : undefined;
}

/** The letters of the guess being played */
function guessOf(s: State, grid: Grid) {
  const b = guessBoard(s, grid);
  return b
    ? new TileSet(
        "guess",
        (s.staged?.[b.name] ?? []).map((i) => b.tiles[i]),
      )
    : undefined;
}

/** How many rows have been guessed in (on the boards solved last, or not yet) */
function rowsUsed(s: State, grid: Grid) {
  return Math.max(
    0,
    ...grid.boards.map((b) =>
      Math.ceil((getTileSet(s, b.board)?.filledCount ?? 0) / grid.length),
    ),
  );
}

export const guess = component<Record<string, never>>({
  name: "guess",
  section: "make",
  doc: "Type a guess of the secret word into the next row of the guess grid (on every board not yet solved)",
  params: {},
  build: (_, g) => {
    const grid = gridOf(g, "guess");
    g.setPlayedWords((s) => {
      const word = guessOf(s, grid)?.word();
      return word ? [word] : [];
    });
    g.realWordsRule = realWord([(s: State) => guessOf(s, grid)]);
    const typeInto = new Map(
      grid.boards.map(({ board }) => [
        board,
        addString("guess", grid.keyboard, board, {
          duplicate: true,
          replaceEmpties: true,
          searchOpts: { selectFirst: true },
        }),
      ]),
    );
    g.rule(
      "enter",
      enterRule({
        id: "addString.guess",
        label: { key: "rules.addString", opts: { id: "guess" } },
        handle: (s: State, content: string) => {
          for (const { board } of unsolved(s, grid)) {
            s = typeInto.get(board)!.handle("enter", s, content);
            if (s.invalidities.length > 0) {
              break;
            }
          }
          return s;
        },
      }),
    );
    g.rule(
      "check",
      requireStagedLength((s) => guessBoard(s, grid), grid.length),
    );
    g.computerPlays((s) =>
      guessesAcross(
        s,
        unsolved(s, grid).map(({ board }) => ({
          board,
          marks: marksBeside(s, board)?.name,
        })),
        grid.length,
      ),
    );
    g.describe(
      "rules",
      grid.boards.length === 1
        ? `Type a ${grid.length}-letter guess.`
        : `Type a ${grid.length}-letter guess; it goes on every board not yet solved.`,
    );
  },
});

export const markLetters = component<{ marks: MarkStyle }>({
  name: "mark-letters",
  section: "then",
  doc: "Mark each letter of a guess, and its key: right letter in the right place, in the secret word elsewhere, or not in it. With several words, each key is marked for each board. Or, with marks: counts, mark only how many letters are right, beside the row, and not which (keys are just marked used)",
  params: {
    marks: {
      type: "choice",
      choices: ["letters", "counts"],
      default: "letters",
      doc: "letters: mark each letter of a guess, and its key. counts: beside each guess, only as many marks as there are letters in the right place, and then letters in the word elsewhere, without saying which; keys are only marked as used",
    },
  },
  build: (p, g) => {
    const grid = gridOf(g, "mark-letters");
    const many = grid.boards.length > 1;
    const counts = p.marks === "counts";
    const marksOf = new Map<string, string>();
    if (counts) {
      const names = numbered("marks", grid.boards.length);
      grid.boards.forEach(({ board }, i) => {
        const marks = TileSet.empty(names[i], grid.length * grid.rows);
        marks.dimensions = [grid.length];
        marks.display = { style: "playArea", beside: board };
        g.addTileSet(marks);
        marksOf.set(board, names[i]);
      });
    }
    g.rule(
      "submit",
      submissionRule({
        id: "wordGuessFeedback",
        label: "rules.wordGuessFeedback",
        handle: (s: State) => {
          const k = getTileSet(s, grid.keyboard);
          if (k == null) {
            return s;
          }
          grid.boards.forEach(({ board, answer }, n) => {
            const b = getTileSet(s, board);
            const staged = s.staged?.[board] ?? [];
            if (b == null || staged.length === 0) {
              return;
            }
            const guessed = staged.map((i) => b.tiles[i]);
            const word = guessed.map((t) => t.values[0]).join("");
            const colors = evaluateGuess(word, answerOf(s, answer));
            if (counts) {
              const marks = getTileSet(s, marksOf.get(board)!);
              const row = Math.floor(staged[0] / grid.length) * grid.length;
              markCounts(colors).forEach((c, i) => {
                if (marks && c > 0) {
                  marks.tiles[row + i].colors = [c];
                }
              });
              // keys only say they've been used, not what came of it
              for (const tile of guessed) {
                const key = k.tiles.find((t) => t.values[0] === tile.values[0]);
                if (key) {
                  key.colors = [TILE_COLOR.used];
                }
              }
              return;
            }
            guessed.forEach((tile, i) => {
              tile.colors = [colors[i]];
              const key = k.tiles.find((t) => t.values[0] === tile.values[0]);
              if (key == null) {
                return;
              }
              // one color per board when there are several (0 for nothing known yet)
              const at = many ? n : 0;
              const known = many
                ? grid.boards.map((_, j) => key.colors[j] ?? 0)
                : [...key.colors];
              if (rankOf(known[at]) < rankOf(colors[i])) {
                known[at] = colors[i];
              }
              key.colors = known;
            });
          });
          return s;
        },
      }),
    );
    g.describe(
      "rules",
      counts
        ? "After each guess, beside it, a mark for each letter in the right place, then one for each letter in the word but somewhere else, without saying which letters they are. Keys are marked once they've been used."
        : many
          ? "After each guess, its letters are marked on each board: right letter in the right place, in that board's word but somewhere else, or not in it. Keys are marked for every board."
          : "After each guess, its letters are marked: right letter in the right place, in the word but somewhere else, or not in the word.",
    );
  },
});

export const solved = component<Record<string, never>>({
  name: "solved",
  section: "end",
  doc: "The game ends when every secret word is guessed, scoring a point for each row left after each, and one for the row it was guessed in",
  params: {},
  build: (_, g) => {
    const grid = gridOf(g, "solved");
    g.afterPlay((s) => {
      const rows = grid.boards.map((_, i) => solvedIn(s, grid, i));
      if (rows.some((r) => r == null)) {
        return s;
      }
      const points = rows.reduce((n: number, r) => n + grid.rows + 1 - r!, 0);
      return addMessages(
        { ...s, over: true, score: s.score.addToBase(points) },
        {
          key: "message.wordGuessWon",
          opts: { guesses: `${rowsUsed(s, grid)}`, max: `${grid.rows}` },
        },
      );
    });
    g.describe(
      "end",
      grid.boards.length === 1
        ? "Guessing the word wins, scoring a point for each guess you had left (counting the winning one)."
        : "Guessing every word wins, scoring, for each word, a point for each guess you had left when you got it (counting that one).",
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
    g.afterPlay((s) => {
      if (rowsUsed(s, grid) < grid.rows || unsolved(s, grid).length === 0) {
        return s;
      }
      const words = grid.boards.map((b) => answerOf(s, b.answer));
      return addMessages(
        { ...s, over: true },
        words.length === 1
          ? { key: "message.wordGuessLost", opts: { answer: words[0] } }
          : {
              key: "message.wordGuessLostMany",
              opts: { answers: words.map((w) => `'${w}'`).join(", ") },
            },
      );
    });
    g.describe("end", `Running out of guesses loses.`);
  },
});
