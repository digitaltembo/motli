import test, { suite, TestContext } from "node:test";
import {
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import {
  mixWordsRank,
  mixWordsScore,
  generateBeeLetters,
  mixWords,
} from "./rulesets";

// the required letter first
const LETTERS = "tpaighn";
const dict = dictionary(
  "that",
  "paint",
  "giant",
  "painting",
  "tight",
  "pant",
  "hint",
  "nigh",
  "attaching",
  "taping",
  "ping",
  "aping",
  "tag",
  "pianist",
  "baptist",
);

suite("MixWords", () => {
  test("scores 1 for the shortest words, otherwise length, with a pangram bonus", (t: TestContext) => {
    t.assert.strictEqual(mixWordsScore("that", 7, 4), 1);
    t.assert.strictEqual(mixWordsScore("paint", 7, 4), 5);
    t.assert.strictEqual(mixWordsScore("painting", 7, 4), 8);
    t.assert.strictEqual(mixWordsScore("pathing", 7, 4), 7 + 7);
  });

  test("ranks by share of the maximum score", (t: TestContext) => {
    t.assert.strictEqual(mixWordsRank(0, 100), "starter");
    t.assert.strictEqual(mixWordsRank(20, 100), "skilled");
    t.assert.strictEqual(mixWordsRank(100, 100), "wordsmith");
  });

  test("generates letters from a word with exactly 7 distinct letters", (t: TestContext) => {
    const words = ["pathing", "tight", "giant", "paint", "that"].map(
      (word) => ({
        word,
        mask: [...new Set(word)].reduce(
          (m, c) => m | (1 << (c.charCodeAt(0) - 97)),
          0,
        ),
      }),
    );
    const letters = generateBeeLetters(words, {
      letterCount: 7,
      minAnswers: 5,
      excludeS: true,
    });
    t.assert.deepStrictEqual([...letters].sort(), [..."pathing"].sort());
    // only t is in all 5 of the words
    t.assert.strictEqual(letters[0], "t");
  });

  test("accepts real words using the puzzle letters and the required one", (t: TestContext) => {
    let s = mixWords(dict, { letters: LETTERS });
    t.assert.strictEqual(tileSet(s, "letters").word(), LETTERS);

    t.assert.deepStrictEqual(invalidKeys(play(s, "tag")), ["invalid.tooShort"]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "nigh")), [
      "invalid.missingLetter",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "baptist")), [
      "invalid.invalidString",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "tapt")), [
      "invalid.playAreaIsNotRealWord",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "a")), ["invalid.tooShort"]);

    // letters can be reused
    s = play(s, "that");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.found",
      "message.mixWordsRank",
    ]);
    t.assert.strictEqual(s.score.value, 1);
    t.assert.deepStrictEqual(invalidKeys(play(s, "that")), [
      "invalid.playAreaHasDuplicateWord",
    ]);

    s = play(s, "painting");
    t.assert.strictEqual(s.score.value, 1 + 8);
  });

  test("pangrams, shuffling, hints, and finishing", (t: TestContext) => {
    const withPangram = dictionary("pathing", "that", "paint");
    let s = mixWords(withPangram, { letters: LETTERS });
    s = play(s, "/shuffle");
    t.assert.strictEqual(tileSet(s, "letters").word()[0], "t");
    s = play(s, "/hint");
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.mixWordsHint"]);

    s = play(s, "pathing");
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.mixWordsPangram",
      "message.mixWordsRank",
    ]);
    t.assert.strictEqual(s.score.value, 14);
    s = play(s, "/end");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.mixWordsRank",
      "message.mixWordsMissed",
    ]);

    s = mixWords(withPangram, { letters: LETTERS });
    s = play(s, "that", "paint", "pathing");
    t.assert.ok(s.over);
    t.assert.ok(labelKeys(s.messages).includes("message.foundAll"));
  });

  test("can require several tiles, from fewer tiles", (t: TestContext) => {
    // t and p are required
    let s = mixWords(dict, { letters: "tpain", required: 2 });
    t.assert.deepStrictEqual(invalidKeys(play(s, "tint")), [
      "invalid.missingLetter",
    ]);
    s = play(s, "pant");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    // using all 5 letters earns a bonus of 5
    s = play(s, "paint");
    t.assert.strictEqual(s.score.value, 1 + 5 + 5);

    s = play(s, "/shuffle");
    t.assert.strictEqual(tileSet(s, "letters").word().slice(0, 2), "tp");
  });

  test("generates puzzles with several required letters", (t: TestContext) => {
    const words = ["pathing", "giant", "paint", "that"].map(
      (word) => ({
        word,
        mask: [...new Set(word)].reduce(
          (m, c) => m | (1 << (c.charCodeAt(0) - 97)),
          0,
        ),
      }),
    );
    const letters = generateBeeLetters(words, {
      letterCount: 7,
      required: 2,
      minAnswers: 4,
      excludeS: true,
    });
    // only t and a are both in all 4 of the words
    t.assert.deepStrictEqual([...letters.slice(0, 2)].sort(), ["a", "t"]);
  });
});
