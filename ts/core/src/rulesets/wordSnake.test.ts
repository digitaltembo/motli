import test, { suite, TestContext } from "node:test";
import { Tile } from "../TileSet";
import { coordsAt, findPath, indexAt, neighbors8 } from "../rules/grid/coords";
import { State } from "../types";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import { wordSnake, wordSnakeScore } from "./rulesets";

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

function newGame(opts: Parameters<typeof wordSnake>[2] = {}) {
  const s = wordSnake(dict, bag("abcdefghijklmnop"), { timeLimit: 0, ...opts });
  // c a t x
  // s t q x
  // x x i x
  // x x x x
  setBoard(s, "catx", "stQx", "xxix", "xxxx");
  return s;
}

suite("wordsnake", () => {
  test("draws a square board, with q tiles as qu", (t: TestContext) => {
    const s = wordSnake(dict, bag("qqqqqqqqqqqqqqqqqqqqqqqqq"), { size: 5 });
    const board = tileSet(s, "board");
    t.assert.strictEqual(board.length, 25);
    t.assert.strictEqual(board.width, 5);
    t.assert.ok(board.tiles.every((tile) => tile.values[0] === "qu"));
  });

  test("can be a cube (or more), where tiles touch across every axis and diagonal", (t: TestContext) => {
    const s = wordSnake(dict, bag("abcdefghijklmnopqrstuvwxyz"), {
      dimensions: 3,
      timeLimit: 0,
    });
    const board = tileSet(s, "board");
    t.assert.deepStrictEqual(board.dimensions, [3, 3, 3]);
    t.assert.strictEqual(board.length, 27);
    // the middle touches every other cell; a corner touches 7
    t.assert.strictEqual(neighbors8(board, 13).length, 26);
    t.assert.strictEqual(neighbors8(board, 0).length, 7);
    t.assert.strictEqual(neighbors8(tileSet(newGame(), "board"), 5).length, 8);
    // c, a and t on three layers, each a diagonal step from the last
    board.tiles = board.tiles.map(() => new Tile(["x"]));
    const put = (letter: string, ...coords: number[]) =>
      (board.tiles[indexAt(board, coords)] = new Tile([letter]));
    put("c", 0, 0, 0);
    put("a", 1, 1, 1);
    put("t", 2, 2, 2);
    put("s", 2, 1, 2);
    const path = findPath(board, "cats")!;
    t.assert.deepStrictEqual(
      path.map((i) => coordsAt(board, i)),
      [
        [0, 0, 0],
        [1, 1, 1],
        [2, 2, 2],
        [2, 1, 2],
      ],
    );
    const played = play(s, "cats");
    t.assert.deepStrictEqual(invalidKeys(played), []);
    t.assert.strictEqual(played.score.value, 1);
    // without diagonals, only the 6 cells along the axes touch
    t.assert.strictEqual(findPath(board, "cat", { diagonals: false }), null);
  });

  test("a grid bigger than the tile set reuses its tiles, as dice would", (t: TestContext) => {
    const s = wordSnake(dict, bag("ab"), { dimensions: 4, size: 3 });
    const board = tileSet(s, "board");
    t.assert.strictEqual(board.length, 81);
    t.assert.ok(
      board.tiles.every((tile) => ["a", "b"].includes(tile.values[0])),
    );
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
      [3, 4, 5, 6, 7, 8, 12].map(wordSnakeScore),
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
      "message.wordSnakeOver",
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
