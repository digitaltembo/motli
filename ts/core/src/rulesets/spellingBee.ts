import { random } from "../random";
import { Dictionary, Label, Score, State } from "../types";
import { Tile, TILE_COLOR, TileSet } from "../TileSet";
import { commandRule, submissionRule } from "../rules/events";
import { addString } from "../rules/enter/addString";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { realWord } from "../rules/validators/realWord";
import { noRepeats } from "../rules/validators/noRepeats";
import {
  requireLetter,
  requireMinWordLength,
} from "../rules/validators/wordShape";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import { clear } from "../rules/submit/clear";
import { addMessages, getTileSet } from "../rules/utils";

export type SpellingBeeOpts = {
  /** Minimum word length */
  minLength: number;
  /** Number of distinct letters in the puzzle */
  letterCount: number;
  /**
   * Dictionary of common words used to generate the puzzle and count its answers
   * (any word in the main dictionary is still accepted)
   */
  answers: Dictionary;
  /** Use specific letters instead of generating a puzzle; the first is the center */
  letters: string;
  /** Fewest answers a generated puzzle may have */
  minAnswers: number;
  /** Leave "s" out of generated puzzles, since it makes plurals of everything */
  excludeS: boolean;
};

const A = "a".charCodeAt(0);
function maskOf(word: string) {
  let mask = 0;
  for (const c of word) {
    mask |= 1 << (c.charCodeAt(0) - A);
  }
  return mask;
}
function bitCount(n: number) {
  let count = 0;
  for (; n; n &= n - 1) count++;
  return count;
}

/** Points for a word: 1 for the shortest words, otherwise its length, plus a bonus for using every letter */
export function beeWordScore(
  word: string,
  letterCount: number,
  minLength: number,
) {
  const base = word.length <= minLength ? 1 : word.length;
  return base + (bitCount(maskOf(word)) === letterCount ? letterCount : 0);
}

/** Ranks, and the fraction of the puzzle's maximum score needed for each */
export const BEE_RANKS: [name: string, fraction: number][] = [
  ["egg", 0],
  ["larva", 0.02],
  ["pupa", 0.05],
  ["worker", 0.1],
  ["forager", 0.2],
  ["builder", 0.3],
  ["guard", 0.45],
  ["drone", 0.6],
  ["queen", 0.75],
];

export function beeRank(score: number, max: number) {
  let rank = BEE_RANKS[0][0];
  for (const [name, fraction] of BEE_RANKS) {
    if (score >= Math.ceil(fraction * max)) {
      rank = name;
    }
  }
  return rank;
}

/** Words eligible for a puzzle: lowercase letters only, long enough, and in the main dictionary */
function eligibleWords(
  dictionary: Dictionary,
  answers: Dictionary,
  minLength: number,
) {
  const words: { word: string; mask: number }[] = [];
  for (const { word } of answers.allWords()) {
    if (
      word.length >= minLength &&
      /^[a-z]+$/.test(word) &&
      (answers === dictionary || dictionary.contains(word))
    ) {
      words.push({ word, mask: maskOf(word) });
    }
  }
  return words;
}

function solutionsFor(
  words: { word: string; mask: number }[],
  letters: string,
) {
  const all = maskOf(letters);
  const center = maskOf(letters[0]);
  return words
    .filter(({ mask }) => (mask & ~all) === 0 && (mask & center) !== 0)
    .map(({ word }) => word);
}

/**
 * Generates puzzle letters (center first) from a random word using exactly `letterCount`
 * distinct letters, with a center letter that leaves at least `minAnswers` answers
 */
export function generateBeeLetters(
  words: { word: string; mask: number }[],
  opts: Pick<SpellingBeeOpts, "letterCount" | "minAnswers" | "excludeS">,
): string {
  const sMask = maskOf("s");
  const pangrams = words.filter(
    ({ mask }) =>
      bitCount(mask) === opts.letterCount && !(opts.excludeS && mask & sMask),
  );
  for (let attempt = 0; attempt < 200 && pangrams.length > 0; attempt++) {
    const { word } = pangrams[Math.floor(random() * pangrams.length)];
    const distinct = [...new Set(word.split(""))];
    const centers = distinct.filter(
      (c) =>
        solutionsFor(words, [c, ...distinct.filter((d) => d !== c)].join(""))
          .length >= opts.minAnswers,
    );
    if (centers.length > 0) {
      const center = centers[Math.floor(random() * centers.length)];
      return [center, ...distinct.filter((d) => d !== center)].join("");
    }
  }
  throw new Error("Could not generate a spelling bee puzzle");
}

/**
 * Spelling bee: make words from the hive's letters, always including the center letter.
 * Letters can be reused. Words using every letter earn a bonus. Ranks are based on the
 * share of the puzzle's total points you've earned
 */
export function spellingBee(
  dictionary: Dictionary,
  opts: Partial<SpellingBeeOpts> = {},
): State {
  const minLength = opts.minLength ?? 4;
  const letterCount = opts.letterCount ?? 7;
  const words = eligibleWords(
    dictionary,
    opts.answers ?? dictionary,
    minLength,
  );
  const letters =
    opts.letters?.toLowerCase() ??
    generateBeeLetters(words, {
      letterCount,
      minAnswers: opts.minAnswers ?? 15,
      excludeS: opts.excludeS ?? true,
    });
  const solutions = solutionsFor(words, letters);
  const maxScore = solutions.reduce(
    (acc, w) => acc + beeWordScore(w, letterCount, minLength),
    0,
  );
  const remaining = new Set(solutions);
  const found: string[] = [];

  const hive = new TileSet(
    "hive",
    letters
      .split("")
      .map(
        (l, i) =>
          new Tile([l], { colors: i === 0 ? [TILE_COLOR.present] : [] }),
      ),
    [],
    { style: "hand", boxed: true, title: "hive (center letter first)" },
  );
  const playArea = TileSet.empty("playArea", 64);
  playArea.display = { style: "hidden" };

  const rank = (s: State): Label => ({
    key: "message.beeRank",
    opts: {
      rank: beeRank(s.score.value, maxScore),
      score: `${s.score.value}`,
      max: `${maxScore}`,
    },
  });

  const scoreWord = submissionRule({
    id: "beeScore",
    label: "rules.beeScore",
    handle: (s: State) => {
      const word = getTileSet(s, playArea.name)?.word() ?? "";
      const points = beeWordScore(word, letterCount, minLength);
      const pangram = bitCount(maskOf(word)) === letterCount;
      found.push(word);
      remaining.delete(word);
      s = { ...s, score: s.score.addToBase(points) };
      s = addMessages(
        s,
        {
          key: pangram ? "message.beePangram" : "message.found",
          opts: { word, points: `${points}` },
        },
        rank(s),
      );
      if (remaining.size === 0) {
        return addMessages({ ...s, over: true }, "message.beeAllFound");
      }
      return s;
    },
  });

  return {
    game: "spelling-bee",
    tileSets: [hive, playArea],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    rules: [
      // on enter: letters can be reused, so tiles are duplicated out of the hive
      addString("toPlayArea", hive.name, playArea.name, {
        duplicate: true,
        replaceEmpties: true,
        searchOpts: { selectFirst: true },
      }),
      VALIDATE_ON_ENTER,

      // on validate
      requireMinWordLength(playArea.name, minLength),
      requireLetter(playArea.name, letters[0]),
      realWord([playArea.name]),
      noRepeats([playArea.name]),
      SUBMIT_IF_VALIDATED,

      // on submit
      scoreWord,
      clear([playArea.name]),

      // commands
      commandRule("shuffle")({
        id: "beeShuffle",
        label: "rules.beeShuffle",
        // keep the center letter first
        handle: (s: State) => {
          const h = getTileSet(s, hive.name);
          if (h) {
            const [center, ...rest] = h.tiles;
            const outer = new TileSet("outer", rest);
            outer.shuffle();
            h.tiles = [center, ...outer.tiles];
          }
          return s;
        },
      }),
      commandRule("words")({
        id: "beeWords",
        label: "rules.beeWords",
        handle: (s: State) =>
          addMessages(
            s,
            {
              key: "message.foundWords",
              opts: {
                count: `${found.length}`,
                words: [...found].sort().join(", ") || "none yet",
              },
            },
            rank(s),
          ),
      }),
      commandRule("hint")({
        id: "beeHint",
        label: "rules.beeHint",
        handle: (s: State) => {
          const byStart: Record<string, number> = {};
          for (const w of remaining) {
            const key = w.substring(0, 2);
            byStart[key] = (byStart[key] ?? 0) + 1;
          }
          return addMessages(s, {
            key: "message.beeHint",
            opts: {
              count: `${remaining.size}`,
              hints:
                Object.entries(byStart)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([start, n]) => `${start.toUpperCase()}-${n}`)
                  .join(" ") || "none",
            },
          });
        },
      }),
      commandRule("end")({
        id: "beeEnd",
        label: "rules.beeEnd",
        handle: (s: State) =>
          addMessages({ ...s, over: true }, rank(s), {
            key: "message.beeMissed",
            opts: {
              count: `${remaining.size}`,
              words: [...remaining].sort().join(", ") || "none",
            },
          }),
      }),
    ],
  };
}
