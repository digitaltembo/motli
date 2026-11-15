import test, { suite, TestContext } from "node:test";
import { TILE_COLOR } from "../TileSet";
import {
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import { evaluateGuess, pickAnswer, wordGuess } from "./rulesets";

const { correct: G, present: Y, absent: X } = TILE_COLOR;
const dict = dictionary("crane", "slate", "tests", "eerie", "speed", "abbey");

suite("wordguess evaluateGuess", () => {
  test("all correct", (t: TestContext) => {
    t.assert.deepStrictEqual(evaluateGuess("slate", "slate"), [G, G, G, G, G]);
  });
  test("mixed", (t: TestContext) => {
    t.assert.deepStrictEqual(evaluateGuess("crane", "slate"), [X, X, G, X, G]);
  });
  test("repeated letters only marked as many times as they appear", (t: TestContext) => {
    // answer has one e that isn't matched exactly; only the first extra e is yellow
    t.assert.deepStrictEqual(evaluateGuess("eerie", "speed"), [Y, Y, X, X, X]);
    t.assert.deepStrictEqual(evaluateGuess("speed", "abbey"), [X, X, X, G, X]);
  });
});

suite("wordguess game", () => {
  test("picks an answer of the right length from both dictionaries", (t: TestContext) => {
    const answers = dictionary("slate", "zzzzz", "sea");
    for (let i = 0; i < 10; i++) {
      t.assert.strictEqual(pickAnswer(dict, 5, answers), "slate");
    }
  });

  test("rejects non-words and wrong lengths without using a guess", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate" });
    s = play(s, "xxxxx");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.playAreaIsNotRealWord"]);
    s = play(s, "abc");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.wrongLength"]);
    t.assert.strictEqual(tileSet(s, "board").filledCount, 0);
  });

  test("colors guesses and the keyboard, and wins", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate" });
    s = play(s, "crane");
    const board = tileSet(s, "board");
    t.assert.deepStrictEqual(
      board.tiles.slice(0, 5).map((tile) => tile.colors[0]),
      [X, X, G, X, G],
    );
    const key = (l: string) =>
      tileSet(s, "keyboard").tiles.find((k) => k.values[0] === l)?.colors[0];
    t.assert.strictEqual(key("c"), X);
    t.assert.strictEqual(key("a"), G);
    t.assert.strictEqual(key("s"), undefined);
    t.assert.ok(!s.over);

    s = play(s, "SLATE");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordGuessWon"]);
    t.assert.strictEqual(s.score.value, 5);
    s = play(s, "crane");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.gameOver"]);
  });

  test("loses after running out of guesses", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate", maxGuesses: 2 });
    s = play(s, "crane", "tests");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordGuessLost"]);
  });
});
