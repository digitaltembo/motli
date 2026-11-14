import test, { suite, TestContext } from "node:test";
import {
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import {
  beeRank,
  beeWordScore,
  generateBeeLetters,
  spellingBee,
} from "./spellingBee";

// center letter first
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

suite("spelling bee", () => {
  test("scores 1 for the shortest words, otherwise length, with a pangram bonus", (t: TestContext) => {
    t.assert.strictEqual(beeWordScore("that", 7, 4), 1);
    t.assert.strictEqual(beeWordScore("paint", 7, 4), 5);
    t.assert.strictEqual(beeWordScore("painting", 7, 4), 8);
    t.assert.strictEqual(beeWordScore("pathing", 7, 4), 7 + 7);
  });

  test("ranks by share of the maximum score", (t: TestContext) => {
    t.assert.strictEqual(beeRank(0, 100), "egg");
    t.assert.strictEqual(beeRank(20, 100), "forager");
    t.assert.strictEqual(beeRank(100, 100), "queen");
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

  test("accepts real words using the hive letters and the center", (t: TestContext) => {
    let s = spellingBee(dict, { letters: LETTERS });
    t.assert.strictEqual(tileSet(s, "hive").word(), LETTERS);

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
      "message.beeRank",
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
    let s = spellingBee(withPangram, { letters: LETTERS });
    s = play(s, "/shuffle");
    t.assert.strictEqual(tileSet(s, "hive").word()[0], "t");
    s = play(s, "/hint");
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.beeHint"]);

    s = play(s, "pathing");
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.beePangram",
      "message.beeRank",
    ]);
    t.assert.strictEqual(s.score.value, 14);
    s = play(s, "/end");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.beeRank",
      "message.beeMissed",
    ]);

    s = spellingBee(withPangram, { letters: LETTERS });
    s = play(s, "that", "paint", "pathing");
    t.assert.ok(s.over);
    t.assert.ok(labelKeys(s.messages).includes("message.beeAllFound"));
  });
});
