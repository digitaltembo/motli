import { random } from "../random";
import { Dictionary, Score, State } from "../types";
import { Tile, TILE_COLOR, TileSet } from "../TileSet";
import { submissionRule } from "../rules/events";
import { addString } from "../rules/enter/addString";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { realWord } from "../rules/validators/realWord";
import { requireStagedLength } from "../rules/validators/requireStagedLength";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import { addMessages, getTileSet } from "../rules/utils";

const KEYBOARD_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

export type WordleOpts = {
  /** Length of the words to guess */
  length: number;
  /** Number of guesses before losing */
  maxGuesses: number;
  /** Dictionary from which to pick the answer (must also be in the main dictionary) */
  answers?: Dictionary;
  /** Use a specific answer instead of a random one */
  answer?: string;
};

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

/**
 * Guess the hidden word. Each guess is typed in directly; letters are colored
 * green (right place), yellow (wrong place), or gray (not in the word)
 */
export function wordle(
  dictionary: Dictionary,
  opts: Partial<WordleOpts> = {},
): State {
  const length = opts.length ?? 5;
  const maxGuesses = opts.maxGuesses ?? 6;
  const answerWord =
    opts.answer?.toLowerCase() ?? pickAnswer(dictionary, length, opts.answers);

  const answer = new TileSet(
    "answer",
    answerWord.split("").map((l) => new Tile([l])),
  );
  answer.display = { style: "hidden" };

  const board = TileSet.empty("board", length * maxGuesses);
  board.dimensions = [length];
  board.display = { style: "playArea", boxed: true };

  const keyboardWidth = Math.max(...KEYBOARD_ROWS.map((r) => r.length));
  const keyboard = new TileSet(
    "keyboard",
    KEYBOARD_ROWS.flatMap((row) => [
      ...row.split("").map((l) => new Tile([l])),
      ...Array.from({ length: keyboardWidth - row.length }).map(() =>
        Tile.empty(),
      ),
    ]),
    [keyboardWidth],
    { style: "hand" },
  );

  const feedback = submissionRule({
    id: "wordleFeedback",
    label: "rules.wordleFeedback",
    handle: (s: State) => {
      const b = getTileSet(s, board.name);
      const k = getTileSet(s, keyboard.name);
      const a = getTileSet(s, answer.name);
      const staged = s.staged?.[board.name] ?? [];
      if (b == null || k == null || a == null) {
        return s;
      }
      const target = a.word();
      const guessed = staged.map((i) => b.tiles[i]);
      const guess = guessed.map((t) => t.values[0]).join("");
      const colors = evaluateGuess(guess, target);
      guessed.forEach((tile, i) => {
        tile.colors = [colors[i]];
        const key = k.tiles.find((t) => t.values[0] === tile.values[0]);
        if (key && (COLOR_RANK[key.colors[0]] ?? 0) < COLOR_RANK[colors[i]]) {
          key.colors = [colors[i]];
        }
      });

      const guessesUsed = Math.ceil((staged[staged.length - 1] + 1) / length);
      if (guess === target) {
        s = {
          ...s,
          over: true,
          score: s.score.addToBase(maxGuesses + 1 - guessesUsed),
        };
        return addMessages(s, {
          key: "message.wordleWon",
          opts: { guesses: `${guessesUsed}`, max: `${maxGuesses}` },
        });
      }
      if (guessesUsed >= maxGuesses) {
        return addMessages(
          { ...s, over: true },
          { key: "message.wordleLost", opts: { answer: target } },
        );
      }
      return s;
    },
  });

  return {
    game: "wordle",
    tileSets: [board, keyboard, answer],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    rules: [
      // on enter
      addString("guess", keyboard.name, board.name, {
        duplicate: true,
        replaceEmpties: true,
        searchOpts: { selectFirst: true },
      }),
      VALIDATE_ON_ENTER,

      // on validate
      requireStagedLength(board.name, length),
      realWord([
        (s) => {
          const b = getTileSet(s, board.name);
          const staged = s.staged?.[board.name] ?? [];
          return (
            b &&
            new TileSet(
              "guess",
              staged.map((i) => b.tiles[i]),
            )
          );
        },
      ]),
      SUBMIT_IF_VALIDATED,

      // on submit
      feedback,
    ],
  };
}
