import test, { suite, TestContext } from "node:test";
import { Tile } from "../TileSet";
import { findPath } from "../rules/grid/coords";
import { State } from "../types";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import { boggle, boggleWordScore } from "./boggle";

const dict = dictionary(
  "cat",
  "cats",
  "tact",
  "act",
  "quit",
  "quits",
  "acts",
  "scat",
);

/** Sets the board to the provided rows (a "Q" becomes a "qu" tile) */
function setBoard(s: State, ...rowStrings: string[]) {
  tileSet(s, "board").tiles = rowStrings
    .join("")
    .split("")
    .map((l) => new Tile([l === "Q" ? "qu" : l]));
}

function newGame(opts: Parameters<typeof boggle>[2] = {}) {
  const s = boggle(dict, bag("abcdefghijklmnop"), { timeLimit: 0, ...opts });
  // c a t x
  // s t q x
  // x x i x
  // x x x x
  setBoard(s, "catx", "stQx", "xxix", "xxxx");
  return s;
}

suite("boggle", () => {
  test("draws a square board, with q tiles as qu", (t: TestContext) => {
    const s = boggle(dict, bag("qqqqqqqqqqqqqqqqqqqqqqqqq"), { size: 5 });
    const board = tileSet(s, "board");
    t.assert.strictEqual(board.length, 25);
    t.assert.strictEqual(board.width, 5);
    t.assert.ok(board.tiles.every((tile) => tile.values[0] === "qu"));
  });

  test("finds paths through adjacent tiles, including diagonals, without reuse", (t: TestContext) => {
    const board = tileSet(newGame(), "board");
    t.assert.deepStrictEqual(findPath(board, "cat"), [0, 1, 2]);
    // c -> a -> t (below) -> s (left), or diagonally via the other t
    t.assert.deepStrictEqual(findPath(board, "cats"), [0, 1, 5, 4]);
    t.assert.strictEqual(findPath(board, "tact")?.length, 4);
    // only one c, so it can't be reused
    t.assert.strictEqual(findPath(board, "cac"), null);
    // c and i aren't adjacent
    t.assert.strictEqual(findPath(board, "ci"), null);
    // qu takes up a single tile
    t.assert.deepStrictEqual(findPath(board, "quit"), [6, 10, 5]);
  });

  test("scores valid words by length", (t: TestContext) => {
    t.assert.deepStrictEqual(
      [3, 4, 5, 6, 7, 8, 12].map(boggleWordScore),
      [1, 1, 2, 3, 5, 11, 11],
    );
    let s = play(newGame(), "cat", "quits");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.found"]);
    t.assert.strictEqual(s.score.value, 1 + 2);
    s = play(s, "/words");
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.foundWords"]);
  });

  test("rejects words that are short, not on the board, not real, or repeated", (t: TestContext) => {
    let s = newGame();
    t.assert.deepStrictEqual(invalidKeys(play(s, "at")), ["invalid.tooShort"]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "sit")), [
      "invalid.notOnBoard",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "tat")), [
      "invalid.playAreaIsNotRealWord",
    ]);
    s = play(s, "cat");
    t.assert.deepStrictEqual(invalidKeys(play(s, "CAT")), [
      "invalid.playAreaHasDuplicateWord",
    ]);
    t.assert.strictEqual(s.score.value, 1);
  });

  test("ends when time runs out, ignoring the late word", (t: TestContext) => {
    let clock = 0;
    let s = newGame({ timeLimit: 60, now: () => clock });
    s = play(s, "cat");
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.timeLeft",
      "message.found",
    ]);
    clock = 61_000;
    s = play(s, "quit");
    t.assert.ok(s.over);
    t.assert.strictEqual(s.score.value, 1);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.timeUp",
      "message.boggleOver",
    ]);
  });

  test("ends on /end", (t: TestContext) => {
    const s = play(newGame(), "cat", "/end");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(invalidKeys(play(s, "tact")), [
      "invalid.gameOver",
    ]);
  });
});
