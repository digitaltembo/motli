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
import { wordRush } from "./rulesets";

const dict = dictionary("cat", "cats", "at", "ab", "bat");

function newGame(bagLetters = "bbbbbb") {
  const s = wordRush(dict, bag(bagLetters), { handSize: 3, gridSize: 6 });
  setHand(s, "hand", "cat");
  return s;
}

suite("wordrush", () => {
  test("grids can have more dimensions, with words along any axis", (t: TestContext) => {
    let s = wordRush(dict, bag("bbbbbb"), {
      handSize: 3,
      gridSize: 5,
      dimensions: 3,
    });
    t.assert.deepStrictEqual(tileSet(s, "grid").dimensions, [5, 5, 5]);
    setHand(s, "hand", "cat");
    // down the z axis, then "ab" along y through its a
    s = play(s, "cat 2,2,2z", "/draw");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(tileSet(s, "hand").word(), "b");
    s = play(s, "ab 2,2,3y");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    // b next to the c along x makes "bc", which isn't a word
    setHand(s, "hand", "b");
    t.assert.deepStrictEqual(invalidKeys(play(s, "b 1,2,2x")), [
      "invalid.notWords",
    ]);
  });

  test("deals a hand from the pool", (t: TestContext) => {
    const s = wordRush(dict, bag("abcdefghij"), { handSize: 4 });
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 4);
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 6);
  });

  test("every play must leave the grid connected and made of words", (t: TestContext) => {
    let s = newGame();
    t.assert.deepStrictEqual(invalidKeys(play(s, "/draw")), [
      "invalid.tilesRemaining",
    ]);

    t.assert.deepStrictEqual(invalidKeys(play(s, "ta 1a")), [
      "invalid.notWords",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "tac a1")), [
      "invalid.notWords",
    ]);
    s = play(s, "at 1a");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    // a word of its own, away from the rest
    t.assert.deepStrictEqual(invalidKeys(play(s, "c 3a")), [
      "invalid.gridNotConnected",
    ]);
    t.assert.strictEqual(tileSet(s, "grid").filledCount, 2);

    s = play(s, "/lift 1a 2", "cat 2b");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    s = play(s, "/draw");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.drawSolo"]);
    t.assert.strictEqual(tileSet(s, "hand").word(), "b");
    t.assert.strictEqual(s.score.value, 1);

    t.assert.deepStrictEqual(invalidKeys(play(s, "bat b2")), [
      "invalid.conflictingTile",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "tab d1")), [
      "invalid.notInHand",
    ]);
    // "ab" down through the a of "cat"
    s = play(s, "ab c2");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    s = play(s, "/draw");
    t.assert.deepStrictEqual(invalidKeys(s), []);
  });

  test("without a position, the first word goes in the center and later ones where they fit", (t: TestContext) => {
    let s = play(newGame(), "cat");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(rows(tileSet(s, "grid"))[3], "..cat.");

    setHand(s, "hand", "sb");
    s = play(s, "cats");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.placedAt"]);
    t.assert.strictEqual(rows(tileSet(s, "grid"))[3], "..cats");

    // "bat" would need a second a; "tab" can't connect without one either
    t.assert.deepStrictEqual(invalidKeys(play(s, "tab")), [
      "invalid.noValidPlacement",
    ]);
  });

  test("lifting can break the grid, but the next play can't leave pieces behind", (t: TestContext) => {
    let s = play(newGame(), "cat 2a");
    setHand(s, "hand", "sb");
    s = play(s, "cats 2a");
    t.assert.deepStrictEqual(invalidKeys(s), []);

    // taking the "a" out leaves "c" and "ts" behind, which is fine for now...
    s = play(s, "/lift 2b");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(rows(tileSet(s, "grid"))[1], "c.ts..");
    // ...but a play elsewhere can't leave them there
    t.assert.deepStrictEqual(invalidKeys(play(s, "ab b1")), [
      "invalid.notWords",
    ]);
    // without a position, only places that mend the gap are found: down through it
    const mended = play(s, "ab");
    t.assert.deepStrictEqual(invalidKeys(mended), []);
    t.assert.deepStrictEqual(rows(tileSet(mended, "grid")).slice(1, 3), [
      "cats..",
      ".b....",
    ]);
    // putting it back mends it too
    s = play(s, "cats 2a");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(rows(tileSet(s, "grid"))[1], "cats..");

    // lifting the fragments too is another way
    s = play(s, "/lift 2a 4", "cats 4a");
    t.assert.deepStrictEqual(invalidKeys(s), []);
  });

  test("swapping trades one tile for three", (t: TestContext) => {
    // 3 of these are dealt at the start
    let s = newGame("xyzxyz");
    t.assert.deepStrictEqual(invalidKeys(play(s, "/swap q")), [
      "invalid.notInHand",
    ]);
    s = play(s, "/swap c");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(tileSet(s, "hand").filledCount, 5);
    t.assert.strictEqual(tileSet(s, "bag").word(), "c");
    // only one tile left in the pool
    t.assert.deepStrictEqual(invalidKeys(play(s, "/swap a")), [
      "invalid.bagTooSmall",
    ]);
  });

  test("drawing with an empty pool wins", (t: TestContext) => {
    let s = newGame("");
    s = play(s, "cat 3c", "/draw");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.usedAll"]);
  });
});
