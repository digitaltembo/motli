import test, { suite, TestContext } from "node:test";
import { coordsAt, indexAt } from "../rules/grid/coords";
import { PREMIUM } from "../rules/grid/scoreStaged";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  setHand,
  tileSet,
} from "../testUtils";
import { ndBoard, ndNotation, gridWords } from "./rulesets";
import { State } from "../types";

const dict = dictionary("cat", "cats", "at", "ta", "act", "tact");

function newGame(dimensions = 3) {
  const s = gridWords(dict, bag("eeeeeeeeeeeeeeeeeeeeeeeeeeeeee"), {
    dimensions,
    size: 7,
  });
  setHand(s, "hand", "catsatx");
  return s;
}

/** Letter at 1-indexed coordinates */
function at(s: State, ...coords: number[]) {
  const board = tileSet(s, "board");
  const tile =
    board.tiles[
      indexAt(
        board,
        coords.map((c) => c - 1),
      )
    ];
  return tile.empty ? "." : tile.values[0];
}

suite("n-dimensional gridwords", () => {
  test("parses and formats n-d positions", (t: TestContext) => {
    const n = ndNotation(3);
    t.assert.deepStrictEqual(n.parse("4,4,4z"), { start: [3, 3, 3], axis: 2 });
    t.assert.deepStrictEqual(n.parse("1,2,3x"), { start: [0, 1, 2], axis: 0 });
    t.assert.strictEqual(n.parse("4,4x"), null);
    t.assert.strictEqual(n.parse("4,4,4w"), null);
    t.assert.strictEqual(n.format({ start: [0, 6, 2], axis: 1 }), "1,7,3y");
  });

  test("builds a symmetric board with the start on a double word", (t: TestContext) => {
    const board = ndBoard(3, 7);
    t.assert.strictEqual(board.length, 343);
    t.assert.deepStrictEqual(board.dimensions, [7, 7, 7]);
    t.assert.strictEqual(board.tiles[171].colors[0], PREMIUM.doubleWord);
    t.assert.deepStrictEqual(coordsAt(board, 171), [3, 3, 3]);
    // corners are triple words
    t.assert.strictEqual(board.tiles[0].colors[0], PREMIUM.tripleWord);
    t.assert.strictEqual(board.tiles[342].colors[0], PREMIUM.tripleWord);
    t.assert.throws(() => ndBoard(3, 6));
  });

  test("plays words along any axis, checking words along every other axis", (t: TestContext) => {
    let s = play(newGame(), "cat 3,4,4x");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(s.game, "gridwords");
    t.assert.deepStrictEqual(
      [at(s, 3, 4, 4), at(s, 4, 4, 4), at(s, 5, 4, 4)],
      ["c", "a", "t"],
    );
    // center is a double word
    t.assert.strictEqual(s.score.value, 6);

    // down the z axis through the a: "at" placing t at z=5
    setHand(s, "hand", "tsxxxxx");
    s = play(s, "at 4,4,4z");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(at(s, 4, 4, 5), "t");

    // a tile next to the new t along x forms "ts" along x, which isn't a word
    t.assert.deepStrictEqual(invalidKeys(play(s, "ts 4,4,5x")), [
      "invalid.notWords",
    ]);
    // not connected
    setHand(s, "hand", "atxxxxx");
    t.assert.deepStrictEqual(invalidKeys(play(s, "at 1,1,1y")), [
      "invalid.notConnected",
    ]);
    // position must have as many coordinates as the board has dimensions
    t.assert.deepStrictEqual(invalidKeys(play(s, "at 4,4y")), [
      "invalid.placementFormat",
    ]);
  });

  test("finds where a word fits when no position is given", (t: TestContext) => {
    let s = play(newGame(), "cat");
    // c, a, or t on the center, along any of the 3 axes
    t.assert.strictEqual(s.choices?.length, 9);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.choosePlacement",
    ]);
    s = play(s, "1");
    t.assert.strictEqual(tileSet(s, "board").filledCount, 3);

    setHand(s, "hand", "sxxxxxx");
    s = play(s, "cats");
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.placedAt",
      "message.played",
    ]);
  });

  test("works in 4 dimensions", (t: TestContext) => {
    let s = newGame(4);
    t.assert.strictEqual(tileSet(s, "board").length, 7 ** 4);
    s = play(s, "cat 4,4,2,4z");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    setHand(s, "hand", "tacxxxx");
    // "tact" along w through the final t of cat at (4,4,4,4)
    s = play(s, "tact 4,4,4,1w");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(at(s, 4, 4, 4, 1), "t");
    t.assert.strictEqual(at(s, 4, 4, 4, 4), "t");
  });
});
