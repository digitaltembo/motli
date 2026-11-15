import test, { suite, TestContext } from "node:test";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  rows,
  setHand,
  tileSet,
} from "../testUtils";
import { gridWords } from "./rulesets";

const dict = dictionary(
  "cat",
  "cats",
  "it",
  "at",
  "dog",
  "scat",
  "tic",
  "abcdefg",
);
const scores = { c: 3, a: 1, t: 1, s: 1, i: 1 };

function newGame(bagLetters = "eeeeeeeeeeeeeeeeeeee") {
  const s = gridWords(dict, bag(bagLetters, scores), true);
  setHand(s, "hand", "catsixz", { ...scores, x: 8, z: 10 });
  return s;
}

suite("gridwords", () => {
  test("deals a full rack from the bag", (t: TestContext) => {
    const s = gridWords(dict, bag("abcdefghij"), true);
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 7);
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 3);
  });

  test("first word must cover the center", (t: TestContext) => {
    const s = play(newGame(), "cat 8d");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.mustCoverStart"]);
    t.assert.strictEqual(tileSet(s, "board").filledCount, 0);
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 7);
  });

  test("scores the first word with the center double word and refills", (t: TestContext) => {
    const s = play(newGame(), "cat 8g");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(rows(tileSet(s, "board"))[7], "......cat......");
    t.assert.strictEqual(s.score.value, (3 + 1 + 1) * 2);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.played"]);
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 7);
    // 20 - 7 dealt - 3 refilled
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 10);
  });

  test("later words must connect, match existing tiles, and form real words", (t: TestContext) => {
    let s = play(newGame(), "cat 8g");
    setHand(s, "hand", "itsdogx");

    t.assert.deepStrictEqual(invalidKeys(play(s, "it 1a")), [
      "invalid.notConnected",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "dog 8g")), [
      "invalid.conflictingTile",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "cat 8g")), [
      "invalid.noTilesPlaced",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "caz 8g")), [
      "invalid.conflictingTile",
    ]);
    // "ti" down from i7 isn't a word
    t.assert.deepStrictEqual(invalidKeys(play(s, "ti i8")), [
      "invalid.notWords",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "8g")), [
      "invalid.placementFormat",
    ]);

    // "it" down through the t, with i landing on a double letter: 1*2 + 1
    s = play(s, "it i7");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(s.score.value, 10 + 3);

    // extending a word scores the whole word, but old tiles get no premiums
    s = play(s, "scat 8f");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(s.score.value, 10 + 3 + 6);
  });

  test("checks cross words", (t: TestContext) => {
    let s = play(newGame(), "cat 8g");
    setHand(s, "hand", "ticxxxx");
    // placing "tic" on row 9 under "cat" makes cross words "ct", "ai", "tc"
    s = play(s, "tic 9g");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.notWords"]);
  });

  test("without a position, offers the valid spots as choices", (t: TestContext) => {
    let s = play(newGame(), "cat");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.choosePlacement",
    ]);
    // across or down, with the c, a, or t on the center square
    t.assert.deepStrictEqual(s.choices?.map((c) => c.input).sort(), [
      "cat 8f",
      "cat 8g",
      "cat 8h",
      "cat h6",
      "cat h7",
      "cat h8",
    ]);
    t.assert.deepStrictEqual(
      labelKeys(s.choices?.map((c) => c.label)),
      Array(6).fill("choice.placementScored"),
    );
    // nothing is played until one is chosen
    t.assert.strictEqual(tileSet(s, "board").filledCount, 0);
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 7);

    s = play(s, "2");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(s.score.value, 10);
    t.assert.strictEqual(tileSet(s, "board").filledCount, 3);
    t.assert.strictEqual(s.choices, undefined);
  });

  test("without a position, plays at the only valid spot", (t: TestContext) => {
    let s = play(newGame(), "cat 8g");
    setHand(s, "hand", "sxxxxxx");
    s = play(s, "cats");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.placedAt",
      "message.played",
    ]);
    t.assert.strictEqual(rows(tileSet(s, "board"))[7], "......cats.....");
    t.assert.strictEqual(s.score.value, 10 + 6);

    t.assert.deepStrictEqual(invalidKeys(play(s, "dog")), [
      "invalid.noValidPlacement",
    ]);
    // a number with nothing to choose from is just an invalid word
    t.assert.deepStrictEqual(invalidKeys(play(s, "1")), [
      "invalid.placementFormat",
    ]);
  });

  test("bingo bonus for using the whole rack", (t: TestContext) => {
    const s = newGame();
    setHand(s, "hand", "abcdefg");
    const after = play(s, "abcdefg 8b");
    t.assert.deepStrictEqual(labelKeys(after.messages), [
      "message.playedBingo",
    ]);
    // 7 letters at 1 point with d on a double letter, h8 doubles the word, plus 50
    t.assert.strictEqual(after.score.value, (7 + 1) * 2 + 50);
  });

  test("swap exchanges tiles with the bag", (t: TestContext) => {
    let s = newGame();
    s = play(s, "/swap xz");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    const hand = tileSet(s, "hand").word();
    t.assert.ok(!hand.includes("x") && !hand.includes("z"));
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 7);
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 13);
    t.assert.deepStrictEqual(invalidKeys(play(s, "/swap q")), [
      "invalid.notInHand",
    ]);
  });

  test("game ends when the bag and rack are empty, or on /end", (t: TestContext) => {
    let s = newGame("");
    setHand(s, "hand", "cat");
    s = play(s, "cat 8g");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.played",
      "message.gameOver",
    ]);

    s = play(newGame(), "/end");
    t.assert.ok(s.over);
    // rack of c a t s i x z is subtracted
    t.assert.strictEqual(s.score.value, -(3 + 1 + 1 + 1 + 1 + 8 + 10));
  });
});
