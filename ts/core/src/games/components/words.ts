import { random } from "../../random";
import { Label, Score, State } from "../../types";
import { lettersIn } from "../types";
import { Tile, TILE_COLOR, TileSet } from "../../TileSet";
import { submissionRule, validationRule, enterRule } from "../../rules/events";
import { realWord } from "../../rules/validators/realWord";
import { clear } from "../../rules/submit/clear";
import { findPath } from "../../rules/grid/coords";
import {
  addMessages,
  addValidationErrors,
  announce,
  getTileSet,
  stage,
} from "../../rules/utils";
import { addScore, isMultiplayer, setScore } from "../../rules/turns";
import { GameBuilder } from "../builder";
import { component, titleOf } from "./table";
import { spelledWords, tracedWords } from "../../computer/finders";

/** The shortest word a play can make, if a check says */
function minLengthOf(g: GameBuilder) {
  return g.hasService("minLength")
    ? g.service<number>("minLength", "computer")
    : undefined;
}

/** A hidden tile set holding the word being played, copied from the tiles it's made with */
function wordArea(g: GameBuilder, size: number) {
  const area = TileSet.empty("playArea", size);
  area.display = { style: "hidden" };
  g.addTileSet(area);
  g.setPlayedWords((s) => {
    const word = getTileSet(s, area.name)?.word() ?? "";
    return (s.staged?.[area.name] ?? []).length > 0 && word ? [word] : [];
  });
  g.realWordsRule = realWord([area.name]);
  // a play needs a word; once it's played, the area's cleared
  g.rule("check", requireWord(area.name));
  g.rule("after", clear([area.name]));
  return area;
}

/** Only checks (and so submits) when a word was actually played */
function requireWord(area: string) {
  return validationRule({
    id: "requireWord",
    label: "rules.requireWord",
    handle: (s: State) =>
      (s.staged?.[area] ?? []).length > 0
        ? s
        : addValidationErrors(s, { label: "invalid.noWordFormed" }),
  });
}

export const trace = component<{
  on: string;
  diagonals: boolean;
  reuse: boolean;
}>({
  name: "trace",
  section: "make",
  doc: "Type a word traced through adjacent tiles on a grid",
  params: {
    on: { type: "string", default: "board", doc: "The grid" },
    diagonals: {
      type: "boolean",
      default: true,
      doc: "Whether diagonal tiles count as adjacent",
    },
    reuse: {
      type: "boolean",
      default: false,
      doc: "Whether a tile can be used more than once in a word (though not twice in a row)",
    },
  },
  build: (p, g) => {
    const board = g.tileSet(p.on);
    const area = wordArea(
      g,
      Math.max(board.tiles.length * (p.reuse ? 4 : 1), 16),
    );
    g.rule(
      "enter",
      enterRule({
        id: "traceWord",
        label: "rules.traceWord",
        handle: (s: State, rawWord?: string) => {
          const word = rawWord?.toLowerCase() ?? "";
          const b = getTileSet(s, p.on);
          const a = getTileSet(s, area.name);
          if (b == null || a == null) {
            return addValidationErrors(s, { label: "invalid.invalidTileSet" });
          }
          if (word === "") {
            return s;
          }
          const path = findPath(b, word, {
            diagonals: p.diagonals,
            reuse: p.reuse,
          });
          if (path == null || path.length > a.tiles.length) {
            return addValidationErrors(s, {
              label: { key: "invalid.notOnBoard", opts: { word } },
            });
          }
          path.forEach((i, n) => a.swapIn(b.tiles[i].clone(), n));
          return stage(s, a.name, ...path.map((_, n) => n));
        },
      }),
    );
    g.onFinalize(() => {
      const minLength = minLengthOf(g);
      g.computerPlays((s) =>
        tracedWords(s, p.on, {
          diagonals: p.diagonals,
          reuse: p.reuse,
          minLength,
        }),
      );
    });
    g.ui.trace = { diagonals: p.diagonals, reuse: p.reuse };
    g.ui.singleUse = !p.reuse;
    g.describe(
      "rules",
      `Type words traced through adjacent tiles${p.diagonals ? ", diagonals included" : " (not diagonally)"}, ${p.reuse ? "using tiles as often as you like (but not twice in a row)" : "using each tile once"}.`,
    );
  },
});

export const spell = component<{ from: string; reuse: boolean }>({
  name: "spell",
  section: "make",
  doc: "Type a word spelled with a set of letters",
  params: {
    from: {
      type: "string",
      default: "letters",
      doc: "The letters to spell with",
    },
    reuse: {
      type: "boolean",
      default: true,
      doc: "Whether a letter can be used any number of times in a word",
    },
  },
  build: (p, g) => {
    const area = wordArea(g, 64);
    g.rule(
      "enter",
      enterRule({
        id: "spellWord",
        label: "rules.spellWord",
        handle: (s: State, rawWord?: string) => {
          const word = rawWord?.toLowerCase() ?? "";
          const source = getTileSet(s, p.from);
          const a = getTileSet(s, area.name);
          if (source == null || a == null) {
            return addValidationErrors(s, { label: "invalid.invalidTileSet" });
          }
          const unused = source.tiles.filter((t) => !t.empty);
          const tiles: Tile[] = [];
          for (let rest = word; rest.length > 0; ) {
            const i = unused.findIndex((t) =>
              t.values.some((v) => v && rest.startsWith(v)),
            );
            if (i < 0) {
              return addValidationErrors(s, {
                label: { key: "invalid.invalidString", opts: { string: word } },
              });
            }
            const value = unused[i].values.find(
              (v) => v && rest.startsWith(v),
            )!;
            tiles.push(unused[i]);
            rest = rest.substring(value.length);
            if (!p.reuse) {
              unused.splice(i, 1);
            }
          }
          if (tiles.length > a.tiles.length) {
            return addValidationErrors(s, { label: "invalid.tooLong" });
          }
          tiles.forEach((t, n) =>
            a.swapIn(new Tile([...t.values], { score: t.score }), n),
          );
          return stage(s, a.name, ...tiles.map((_, n) => n));
        },
      }),
    );
    g.onFinalize(() => {
      const minLength = minLengthOf(g);
      g.computerPlays((s) =>
        spelledWords(s, p.from, { reuse: p.reuse, minLength }),
      );
    });
    g.ui.singleUse = !p.reuse;
    g.describe(
      "rules",
      `Make words from the ${titleOf(g, p.from)}. ${p.reuse ? "Letters can be reused." : "Each tile can be used once per word."}`,
    );
  },
});

export const realWords = component<Record<string, never>>({
  name: "real-words",
  section: "check",
  doc: "Every word a play forms must be in the dictionary",
  params: {},
  build: (_, g) => {
    g.rule(
      "check",
      g.realWordsRule ??
        validationRule({
          id: "realWords",
          label: "rules.realWord",
          handle: (s: State) => {
            const invalid = g
              .played(s)
              .filter((w) => !s.dictionaries.some((d) => d.contains(w)));
            return invalid.length
              ? addValidationErrors(s, {
                  label: {
                    key: "invalid.notWords",
                    opts: { words: invalid.join(", ") },
                  },
                })
              : s;
          },
        }),
    );
    g.describe(
      "rules",
      g.ui.mode === "place"
        ? "Every word a play forms must be a real word."
        : "Words must be real words.",
    );
  },
});

export const minLength = component<{ length: number }>({
  name: "min-length",
  section: "check",
  doc: "Words must be at least so long",
  params: {
    length: {
      type: "number",
      default: 3,
      doc: "Fewest letters a word can have",
    },
  },
  build: (p, g) => {
    g.provide("minLength", p.length);
    g.rule(
      "check",
      validationRule({
        id: "requireMinWordLength",
        label: "rules.requireMinWordLength",
        handle: (s: State) =>
          g.played(s).some((w) => w.length < p.length)
            ? addValidationErrors(s, {
                label: {
                  key: "invalid.tooShort",
                  opts: { length: `${p.length}` },
                },
              })
            : s,
      }),
    );
    g.describe("rules", `Words must have at least ${p.length} letters.`);
  },
});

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

/** Words eligible for a puzzle: lowercase letters only, long enough, and in the main dictionary */
function eligibleWords(g: GameBuilder, minLength: number) {
  const words: { word: string; mask: number }[] = [];
  const all = g.answers;
  for (const { word } of all.allWords()) {
    if (
      word.length >= minLength &&
      /^[a-z]+$/.test(word) &&
      (all === g.dictionary || g.dictionary.contains(word))
    ) {
      words.push({ word, mask: maskOf(word) });
    }
  }
  return words;
}

function solutionsFor(
  words: { word: string; mask: number }[],
  letters: string,
  required = 1,
) {
  const all = maskOf(letters);
  const needed = maskOf(letters.slice(0, required));
  return words
    .filter(({ mask }) => (mask & ~all) === 0 && (mask & needed) === needed)
    .map(({ word }) => word);
}

/** Every way of choosing `k` of `items`, in order */
function combinations<T>(items: T[], k: number): T[][] {
  if (k === 0) {
    return [[]];
  }
  return items.flatMap((item, i) =>
    combinations(items.slice(i + 1), k - 1).map((rest) => [item, ...rest]),
  );
}

/**
 * Generates puzzle letters (the required ones first) from a random word using exactly
 * `letterCount` distinct letters, with `required` letters that leave at least `minAnswers`
 * answers. If no puzzle has that many, the one with the most answers found is used.
 */
export function generateBeeLetters(
  words: { word: string; mask: number }[],
  opts: {
    letterCount: number;
    required?: number;
    minAnswers: number;
    excludeS: boolean;
  },
): string {
  const required = Math.min(opts.required ?? 1, opts.letterCount);
  const sMask = maskOf("s");
  const pangrams = words.filter(
    ({ mask }) =>
      bitCount(mask) === opts.letterCount && !(opts.excludeS && mask & sMask),
  );
  let best: { letters: string; answers: number } | undefined;
  for (let attempt = 0; attempt < 200 && pangrams.length > 0; attempt++) {
    const { word } = pangrams[Math.floor(random() * pangrams.length)];
    const distinct = [...new Set(word.split(""))];
    const puzzles = combinations(distinct, required).map((chosen) => {
      const letters = [
        ...chosen,
        ...distinct.filter((d) => !chosen.includes(d)),
      ].join("");
      return {
        letters,
        answers: solutionsFor(words, letters, required).length,
      };
    });
    const good = puzzles.filter((p) => p.answers >= opts.minAnswers);
    if (good.length > 0) {
      return good[Math.floor(random() * good.length)].letters;
    }
    for (const p of puzzles) {
      if (!best || p.answers > best.answers) {
        best = p;
      }
    }
  }
  if (best) {
    return best.letters;
  }
  throw new Error("Could not generate a MixWords puzzle");
}

export const letterPuzzle = component<{
  name: string;
  letters: number;
  required: number;
  minAnswers: number;
  excludeS: boolean;
  given: string | null;
}>({
  name: "letter-puzzle",
  section: "table",
  setBy: {
    kind: "letters",
    read: (text) => ({ given: lettersIn(text) }),
    check: ({ given: letters = "" }, p) => {
      if (new Set(letters).size !== letters.length) {
        return `${letters} should have no letter twice`;
      }
      return letters.length === p.letters
        ? undefined
        : `${letters} should be ${p.letters} letters (the ${p.required === 1 ? "required one" : `${p.required} required ones`} first), not ${letters.length}`;
    },
  },

  doc: "A set of distinct letters, the first of them required in every word, chosen so that there are plenty of words to find",
  params: {
    name: { type: "string", default: "letters", doc: "Name of the tile set" },
    letters: { type: "number", default: 7, doc: "How many distinct letters" },
    required: {
      type: "number",
      default: 1,
      doc: "How many of the letters (the first ones) are required tiles, which every word must use",
    },
    minAnswers: {
      type: "number",
      default: 15,
      doc: "Fewest words a puzzle may have",
    },
    excludeS: {
      type: "boolean",
      default: true,
      doc: 'Leave out "s", which makes plurals of everything',
    },
    given: {
      type: "string",
      default: null,
      doc: "Specific letters to use, required tiles first, instead of a random puzzle",
    },
  },
  build: (p, g) => {
    if (p.required < 1 || p.required > p.letters) {
      throw new Error(
        `letter-puzzle needs between 1 and ${p.letters} required letters, not ${p.required}`,
      );
    }
    const requiredTiles =
      p.required === 1 ? "required tile" : `${p.required} required tiles`;
    // filled in once the shortest word allowed is known
    const letterSet = new TileSet(p.name, [], [], {
      style: "hand",
      boxed: true,
      title: `${p.name} (${requiredTiles} first)`,
    });
    g.addTileSet(letterSet);
    let puzzle: Puzzle | undefined;
    const solve = () => {
      if (!puzzle) {
        const minLength = g.hasService("minLength")
          ? g.service<number>("minLength", "letter-puzzle")
          : 4;
        const words = eligibleWords(g, minLength);
        const letters =
          p.given?.toLowerCase() ??
          generateBeeLetters(words, {
            letterCount: p.letters,
            required: p.required,
            minAnswers: p.minAnswers,
            excludeS: p.excludeS,
          });
        puzzle = {
          letters,
          required: p.required,
          solutions: solutionsFor(words, letters, p.required),
        };
      }
      return puzzle;
    };
    g.provide("puzzle", solve);
    g.provide("solutions", () => solve().solutions);
    g.onFinalize(() => {
      const { letters } = solve();
      letterSet.tiles = letters.split("").map(
        (l, i) =>
          new Tile([l], {
            colors: i < p.required ? [TILE_COLOR.present] : [],
          }),
      );
    });
    g.describe(
      "table",
      p.required === 1
        ? `The ${p.name} has ${p.letters} letters; the first is required.`
        : `The ${p.name} has ${p.letters} letters; the first ${p.required} are required.`,
    );
  },
});

/** A letter puzzle: its letters (the `required` ones first), and its solutions */
export type Puzzle = { letters: string; required: number; solutions: string[] };

/** The letters of the puzzle and its solutions, from letter-puzzle */
export function puzzleOf(g: GameBuilder, by: string) {
  return g.service<() => Puzzle>("puzzle", by)();
}

export const usesLetter = component<{ letter: string }>({
  name: "uses-letter",
  section: "check",
  doc: "Every word must use a letter",
  params: {
    letter: {
      type: "string",
      default: "required",
      doc: 'The letter, or "required" for the puzzle\'s required tiles',
    },
  },
  build: (p, g) => {
    const letters = () => {
      if (p.letter !== "required") {
        return [p.letter.toLowerCase()];
      }
      const { letters, required } = puzzleOf(g, "uses-letter");
      return letters.slice(0, required).split("");
    };
    g.rule(
      "check",
      validationRule({
        id: "requireLetter",
        label: "rules.requireLetter",
        handle: (s: State) => {
          const required = letters();
          for (const w of g.played(s)) {
            const l = required.find((c) => !w.includes(c));
            if (l) {
              return addValidationErrors(s, {
                label: { key: "invalid.missingLetter", opts: { letter: l } },
              });
            }
          }
          return s;
        },
      }),
    );
    g.describe(
      "rules",
      p.letter === "required"
        ? "Every word must use every required tile."
        : `Every word must use the letter ${p.letter.toUpperCase()}.`,
    );
  },
});

export const notRepeated = component<Record<string, never>>({
  name: "not-repeated",
  section: "check",
  doc: "Each player can play each word once",
  params: {},
  build: (_, g) => {
    g.tracksWords = true;
    g.rule(
      "validate",
      validationRule({
        id: "noRepeats",
        label: "rules.noRepeats",
        handle: (s: State) => {
          const found = g.found(s);
          const repeat = g.played(s).find((w) => found.includes(w));
          return repeat
            ? addValidationErrors(s, {
                label: {
                  key: "invalid.playAreaHasDuplicateWord",
                  opts: { duplicateWord: repeat },
                },
              })
            : s;
        },
      }),
    );
    g.describe("rules", "Each word can only be played once.");
  },
});

/** Points by word length: e.g. {"3": 1, "5": 2, "8+": 11}, values a number or "length" */
export type LengthTable = Record<string, number | "length">;

export const WORDSNAKE_SCORES: LengthTable = {
  "3": 1,
  "4": 1,
  "5": 2,
  "6": 3,
  "7": 5,
  "8+": 11,
};

function scoreByLength(table: LengthTable, length: number) {
  let best: { from: number; value: number | "length" } | undefined;
  for (const [key, value] of Object.entries(table)) {
    const m = /^(\d+)(\+)?$/.exec(key.trim());
    if (!m || !(typeof value === "number" || value === "length")) {
      throw new Error(
        `Scores by length are like {"3": 1, "8+": 11}, with numbers or "length", not ${key}: ${value}`,
      );
    }
    const from = +m[1];
    if (from === length) {
      return value === "length" ? length : value;
    }
    if (m[2] && from <= length && (best == null || from > best.from)) {
      best = { from, value };
    }
  }
  if (best == null) {
    return 0;
  }
  return best.value === "length" ? length : best.value;
}

/** Standard wordsnake scoring by word length */
export function wordSnakeScore(length: number) {
  return scoreByLength(WORDSNAKE_SCORES, length);
}

function describeTable(table: LengthTable) {
  const entries = Object.entries(table).sort(
    ([a], [b]) => parseInt(a) - parseInt(b),
  );
  // runs of lengths scoring the same are written as ranges, e.g. 3-4: 1
  const parts: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const [key, value] = entries[i];
    let j = i;
    while (
      j + 1 < entries.length &&
      entries[j + 1][1] === value &&
      !entries[j][0].endsWith("+") &&
      parseInt(entries[j + 1][0]) === parseInt(entries[j][0]) + 1
    ) {
      j++;
    }
    const last = entries[j][0];
    const range = j > i ? `${key}-${last}` : key;
    parts.push(`${range}: ${value === "length" ? "its length" : value}`);
    i = j;
  }
  return parts.join(", ");
}

export const byLength = component<{
  table: LengthTable;
  everyLetterBonus: number | null;
  shared: "score" | "cancel";
}>({
  name: "by-length",
  section: "score",
  doc: "Score words by their length",
  params: {
    table: {
      type: "any",
      default: WORDSNAKE_SCORES,
      doc: 'Points by length, e.g. {"3": 1, "5": 2, "8+": 11}; "length" scores the word\'s length',
    },
    everyLetterBonus: {
      type: "number",
      default: null,
      doc: "Extra points for a word using every letter of the puzzle",
    },
    shared: {
      type: "choice",
      choices: ["score", "cancel"],
      default: "score",
      doc: "With several players playing at once: whether words found by more than one player still score, or cancel out at the end",
    },
  },
  build: (p, g) => {
    scoreByLength(p.table, 0); // checks the table
    const everyLetter = (word: string) => {
      if (p.everyLetterBonus == null) {
        return false;
      }
      const { letters } = puzzleOf(g, "by-length");
      return bitCount(maskOf(word)) === letters.length;
    };
    const score = (word: string) =>
      scoreByLength(p.table, word.length) +
      (everyLetter(word) ? (p.everyLetterBonus ?? 0) : 0);
    g.provide("scoreWord", score);
    g.rule(
      "submit",
      submissionRule({
        id: "lengthScore",
        label: "rules.lengthScore",
        handle: (s: State) => {
          for (const word of g.played(s)) {
            const points = score(word);
            s = addMessages(addScore(s, points), {
              key: everyLetter(word)
                ? "message.mixWordsPangram"
                : "message.found",
              opts: { word, points: `${points}` },
            });
          }
          return s;
        },
      }),
    );
    if (p.shared === "cancel") {
      g.tracksWords = true;
      g.onFinish((s) => {
        if (!g.simultaneous || !isMultiplayer(s)) {
          return s;
        }
        // words found by more than one player don't count
        const lists = (s.players ?? []).map((_, i) => g.found(s, i));
        const counts = new Map<string, number>();
        lists.flat().forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1));
        const shared = [...counts.keys()]
          .filter((w) => counts.get(w)! > 1)
          .sort();
        const summaries: Label[] = [];
        lists.forEach((words, i) => {
          const unique = words.filter((w) => counts.get(w) === 1).sort();
          const points = unique.reduce((acc, w) => acc + score(w), 0);
          s = setScore(s, new Score({ basePoints: points }), i);
          summaries.push({
            key: "message.wordSnakeSummary",
            opts: {
              name: s.players?.[i].name ?? "",
              words: unique.join(", ") || "none",
              points: `${points}`,
            },
          });
        });
        if (shared.length > 0) {
          summaries.push({
            key: "message.wordSnakeShared",
            opts: { words: shared.join(", ") },
          });
        }
        return announce(s, ...summaries);
      });
      g.describe(
        "multiplayer",
        "Everyone plays the same tiles; words found by more than one player score nothing.",
      );
    }
    g.describe(
      "rules",
      `Points by length: ${describeTable(p.table)}.${p.everyLetterBonus ? ` Words using every letter earn ${p.everyLetterBonus} more.` : ""}`,
    );
  },
});

/** Ranks, and the fraction of the puzzle's maximum score needed for each */
export const MIXWORDS_RANKS: [name: string, fraction: number][] = [
  ["starter", 0],
  ["novice", 0.02],
  ["apprentice", 0.05],
  ["regular", 0.1],
  ["skilled", 0.2],
  ["adept", 0.3],
  ["expert", 0.45],
  ["master", 0.6],
  ["wordsmith", 0.75],
];

export function mixWordsRank(
  score: number,
  max: number,
  ranks: [string, number][] = MIXWORDS_RANKS,
) {
  let rank = ranks[0][0];
  for (const [name, fraction] of ranks) {
    if (score >= Math.ceil(fraction * max)) {
      rank = name;
    }
  }
  return rank;
}

/** Points for a MixWords word: 1 for the shortest words, otherwise its length, plus a bonus for using every letter */
export function mixWordsScore(
  word: string,
  letterCount: number,
  minLength: number,
) {
  const base = word.length <= minLength ? 1 : word.length;
  return base + (bitCount(maskOf(word)) === letterCount ? letterCount : 0);
}

export const rank = component<{ ranks: Record<string, number> }>({
  name: "rank",
  section: "then",
  doc: "Ranks by the share of the puzzle's points earned, shown as words are found",
  params: {
    ranks: {
      type: "any",
      default: Object.fromEntries(MIXWORDS_RANKS),
      doc: "Each rank's name, and the share of the most points possible it takes (0 to 1), from lowest to highest",
    },
  },
  build: (p, g) => {
    const list = Object.entries(p.ranks) as [string, number][];
    let max: number | undefined;
    const rankOf = (s: State): Label => {
      if (max == null) {
        const score = g.service<(w: string) => number>("scoreWord", "rank");
        max = puzzleOf(g, "rank").solutions.reduce(
          (acc, w) => acc + score(w),
          0,
        );
      }
      return {
        key: "message.mixWordsRank",
        opts: {
          rank: mixWordsRank(s.score.value, max, list),
          score: `${s.score.value}`,
          max: `${max}`,
        },
      };
    };
    g.provide("rank", rankOf);
    g.rule(
      "submit",
      submissionRule({
        id: "rank",
        label: "rules.rank",
        handle: (s: State) => addMessages(s, rankOf(s)),
      }),
    );
    g.summary = (s) => [rankOf(s)];
    g.describe(
      "rules",
      `Ranks go by your share of the puzzle's points: ${list.map(([name]) => name).join(", ")}.`,
    );
  },
});

/** The words there are to find (a puzzle's answers, or the words hidden in a grid) */
export function solutionsOf(g: GameBuilder, by: string) {
  return g.service<() => string[]>("solutions", by)();
}

/** Words to find not yet found */
function remaining(g: GameBuilder, s: State, by: string) {
  const found = new Set(g.found(s));
  return solutionsOf(g, by).filter((w) => !found.has(w));
}

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

export const allFound = component<Record<string, never>>({
  name: "all-found",
  section: "end",
  doc: "The game ends once every word there is to find (a puzzle's answers, or the words hidden in a grid) is found; ending early shows what was missed",
  params: {},
  build: (_, g) => {
    g.tracksWords = true;
    const startTime = g.clock();
    g.afterPlay((s) =>
      remaining(g, s, "all-found").length === 0
        ? addMessages(
            { ...s, over: true },
            {
              key: "message.foundAll",
              opts: { time: formatTime(g.clock() - startTime) },
            },
          )
        : s,
    );
    const summary = g.summary;
    g.summary = (s) => {
      const missed = remaining(g, s, "all-found").sort();
      return [
        ...(summary?.(s) ?? []),
        {
          key: "message.mixWordsMissed",
          opts: {
            count: `${missed.length}`,
            words: missed.join(", ") || "none",
          },
        },
      ];
    };
    g.describe("end", "The game ends when you've found every word.");
  },
});

export const countHint = component<Record<string, never>>({
  name: "count-hint",
  section: "anytime",
  doc: "/hint: count the words left, by their first two letters",
  params: {},
  build: (_, g) => {
    g.tracksWords = true;
    g.command(
      "hint",
      { doc: "count the words left by their first two letters" },
      (s) => {
        const left = remaining(g, s, "count-hint");
        const byStart: Record<string, number> = {};
        for (const w of left) {
          const key = w.substring(0, 2);
          byStart[key] = (byStart[key] ?? 0) + 1;
        }
        return addMessages(s, {
          key: "message.mixWordsHint",
          opts: {
            count: `${left.length}`,
            hints:
              Object.entries(byStart)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([start, n]) => `${start.toUpperCase()}-${n}`)
                .join(" ") || "none",
          },
        });
      },
    );
  },
});

export const words = component<Record<string, never>>({
  name: "words",
  section: "anytime",
  doc: "/words: list the words you've found",
  params: {},
  build: (_, g) => {
    g.tracksWords = true;
    g.command(
      "words",
      {
        doc: `list the words you've found${g.hasService("rank") ? ", and your rank" : ""}`,
      },
      (s) => {
        const found = g.found(s);
        return addMessages(
          s,
          {
            key: "message.foundWords",
            opts: {
              count: `${found.length}`,
              words: [...found].sort().join(", ") || "none yet",
            },
          },
          ...(g.hasService("rank")
            ? [g.service<(s: State) => Label>("rank", "words")(s)]
            : []),
        );
      },
    );
  },
});
