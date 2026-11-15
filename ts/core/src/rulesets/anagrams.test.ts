import test, { suite, TestContext } from "node:test";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import { anagrams } from "./rulesets";
import { State } from "../types";

const dict = dictionary(
  "rate",
  "tear",
  "rates",
  "stare",
  "treats",
  "seat",
  "east",
);

function words(s: State) {
  return s.tileSets
    .filter((t) => t.name.startsWith("word:"))
    .map((t) => t.word())
    .sort();
}

function withPool(letters: string) {
  // the bag is shuffled, so flip everything into the pool
  let s = anagrams(dict, bag(letters));
  for (let i = 0; i < letters.length; i++) {
    s = play(s, "");
  }
  return s;
}

suite("anagrams", () => {
  test("flips tiles into the pool until the bag is empty", (t: TestContext) => {
    let s = anagrams(dict, bag("abc"));
    s = play(s, "", "/flip");
    t.assert.strictEqual(tileSet(s, "pool").filledCount, 2);
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 1);
    s = play(s, "", "");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.bagEmpty"]);
  });

  test("forms words from the pool", (t: TestContext) => {
    let s = withPool("etarq");
    t.assert.deepStrictEqual(invalidKeys(play(s, "rat")), ["invalid.tooShort"]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "tare")), [
      "invalid.playAreaIsNotRealWord",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "seat")), [
      "invalid.cannotForm",
    ]);
    s = play(s, "rate");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(words(s), ["rate"]);
    t.assert.strictEqual(tileSet(s, "pool").word(), "q");
    t.assert.strictEqual(s.score.value, 4);
  });

  test("grows words by rearranging them with pool tiles", (t: TestContext) => {
    let s = withPool("rates");
    s = play(s, "rate");
    // just adding an s keeps "rate" intact
    t.assert.deepStrictEqual(invalidKeys(play(s, "rates rate")), [
      "invalid.mustRearrange",
    ]);
    s = play(s, "stare");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.grew"]);
    t.assert.deepStrictEqual(words(s), ["stare"]);
    t.assert.strictEqual(tileSet(s, "pool").filledCount, 0);
    t.assert.strictEqual(s.score.value, 5);
  });

  test("targets a specific word to grow", (t: TestContext) => {
    let s = withPool("rateseat");
    s = play(s, "rate", "seat");
    t.assert.deepStrictEqual(words(s), ["rate", "seat"]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "stare tear")), [
      "invalid.noSuchWord",
    ]);
    // no pool tiles left to grow with
    t.assert.deepStrictEqual(invalidKeys(play(s, "treats seat")), [
      "invalid.cannotForm",
    ]);
  });

  test("ends on /end", (t: TestContext) => {
    const s = play(withPool("rate"), "rate", "/end");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.gameOver"]);
  });
});
