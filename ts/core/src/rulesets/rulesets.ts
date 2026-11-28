/**
 * The built-in games as functions, for code (and tests) that make them directly. Each game is
 * defined in games/<id>.yaml; these make it from that definition, with the settings given
 */
import { Dictionary, State } from "../types";
import { TileSet } from "../TileSet";
import { builtinGames, makeGame, MakeGameOpts } from "../games";

export { ndBoard, ndNotation, ND_AXES } from "../games/components/boards";
export { spellFrom } from "../games/components/anagrams";
export {
  evaluateGuess,
  markCounts,
  pickAnswer,
  pickAnswers,
} from "../games/components/guess";
export { hideWords } from "../games/components/search";
export {
  mixWordsRank,
  mixWordsScore,
  MIXWORDS_RANKS,
  wordSnakeScore,
  generateBeeLetters,
} from "../games/components/words";

type Players = string[] | number;

function make(
  id: string,
  dictionary: Dictionary,
  tiles: TileSet | undefined,
  opts: MakeGameOpts & { answers?: Dictionary },
): State {
  const { answers, ...rest } = opts;
  return makeGame(
    builtinGames().require(id),
    { dictionary, tiles, answers },
    rest,
  );
}

/** Drops settings left unset, so the game's defaults apply */
function given<T extends Record<string, unknown>>(o: T) {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined),
  ) as Partial<T>;
}

export type GridWordsOpts = {
  /** Number of dimensions of the board (2 for regular gridwords) */
  dimensions: number;
  /** Width of the board along every axis; must be odd */
  size: number;
  /** Use the standard premium square layout rather than the alternate one */
  originalBoard: boolean;
  /** Names of the players taking turns, or how many players there are */
  players: Players;
};

/** GridWords (games/gridwords.yaml), on a board of 2 or more dimensions */
export function gridWords(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<GridWordsOpts> | boolean = {},
): State {
  // previously the third argument was just `originalBoard`
  const o = typeof opts === "boolean" ? { originalBoard: opts } : opts;
  return make("gridwords", dictionary, tiles, {
    players: o.players,
    options: given({
      layout: o.originalBoard === false ? "alternate" : undefined,
      dimensions: o.dimensions,
      size: o.size,
    }),
  });
}

export type WordSnakeOpts = {
  size: number;
  /** 2 for a square grid, 3 for a cube... */
  dimensions: number;
  minLength: number;
  /** Seconds until the game ends; 0 for no limit */
  timeLimit: number;
  quTiles: boolean;
  /** Clock, for testing */
  now: () => number;
  players: Players;
};

/** WordSnake (games/wordsnake.yaml) */
export function wordSnake(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<WordSnakeOpts> = {},
): State {
  return make("wordsnake", dictionary, tiles, {
    players: opts.players,
    clock: opts.now,
    options: given({
      size: opts.size,
      dimensions: opts.dimensions,
      time: opts.timeLimit,
    }),
    overrides: {
      "dealt-grid": given({ qu: opts.quTiles }),
      "min-length": given({ length: opts.minLength }),
    },
  });
}

export type WordGuessOpts = {
  length: number;
  maxGuesses: number;
  /** How many secret words are guessed at once, each on its own board */
  words: number;
  /** Mark each letter of a guess, or only how many are right (beside the guess) */
  marks: "letters" | "counts";
  /** Dictionary from which to pick the answer (must also be in the main dictionary) */
  answers?: Dictionary;
  /** Use a specific answer instead of a random one (or several, one per board) */
  answer?: string | string[];
};

/** WordGuess (games/wordguess.yaml) */
export function wordGuess(
  dictionary: Dictionary,
  opts: Partial<WordGuessOpts> = {},
): State {
  return make("wordguess", dictionary, undefined, {
    answers: opts.answers,
    options: given({
      length: opts.length,
      guesses: opts.maxGuesses,
      words: opts.words,
      marks: opts.marks,
    }),
    overrides: {
      "secret-word": given(
        Array.isArray(opts.answer)
          ? { answers: opts.answer }
          : { answer: opts.answer },
      ),
    },
  });
}

export type MixWordsOpts = {
  minLength: number;
  letterCount: number;
  /** How many of the letters (the first ones) every word must use */
  required: number;
  /** Common words to make the puzzle from (any word in the main dictionary is accepted) */
  answers: Dictionary;
  /** Specific letters instead of a generated puzzle; the required ones first */
  letters: string;
  minAnswers: number;
  excludeS: boolean;
};

/** MixWords (games/mixwords.yaml) */
export function mixWords(
  dictionary: Dictionary,
  opts: Partial<MixWordsOpts> = {},
): State {
  return make("mixwords", dictionary, undefined, {
    answers: opts.answers,
    options: given({
      tiles: opts.letterCount ?? opts.letters?.length,
      required: opts.required,
    }),
    overrides: {
      "letter-puzzle": given({
        "min-answers": opts.minAnswers,
        "exclude-s": opts.excludeS,
        given: opts.letters,
      }),
      "min-length": given({ length: opts.minLength }),
    },
  });
}

export type WordSearchOpts = {
  size: number;
  wordCount: number;
  minLength: number;
  maxLength: number;
  answers: Dictionary;
  /** Hide specific words instead of random ones */
  words: string[];
  /** Clock, for testing */
  now: () => number;
};

/** Word search (games/wordsearch.yaml) */
export function wordSearch(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<WordSearchOpts> = {},
): State {
  return make("wordsearch", dictionary, tiles, {
    answers: opts.answers,
    clock: opts.now,
    options: given({ size: opts.size, words: opts.wordCount }),
    overrides: {
      "hidden-words": given({
        "min-length": opts.minLength,
        "max-length": opts.maxLength,
        words: opts.words,
      }),
    },
  });
}

export type WordRushOpts = {
  handSize: number;
  /** Width and height of the grid (at most 26, since columns are lettered) */
  gridSize: number;
  /** Tiles drawn when swapping one */
  swapCost: number;
  players: Players;
  /** 2 for a flat grid, 3 for a cube... */
  dimensions: number;
};

/** WordRush (games/wordrush.yaml) */
export function wordRush(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<WordRushOpts> = {},
): State {
  return make("wordrush", dictionary, tiles, {
    players: opts.players,
    options: given({ dimensions: opts.dimensions }),
    overrides: {
      board: given({
        size: opts.gridSize == null ? undefined : Math.min(opts.gridSize, 26),
      }),
      rack: given({ deal: opts.handSize }),
      swap: given({ cost: opts.swapCost }),
    },
  });
}

export type AnagramsOpts = {
  minLength: number;
  players: Players;
};

/** AnaGrams (games/anagrams.yaml) */
export function anagrams(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<AnagramsOpts> = {},
): State {
  return make("anagrams", dictionary, tiles, {
    players: opts.players,
    overrides: { "min-length": given({ length: opts.minLength }) },
  });
}
