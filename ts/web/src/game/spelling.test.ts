import test, { suite, TestContext } from "node:test";
import {
  BasicDictionary,
  wordSnake,
  Tile,
  TileSet,
  wordGuess,
} from "@motli/core";
import {
  backspace,
  inputOf,
  removeSegment,
  Segment,
  tapTile,
  typeText,
} from "./spelling";

const dict = new BasicDictionary(
  ["cat", "quit", "tea"].map((word) => ({ word })),
);

/** A wordsnake game with a known grid, read row by row ("Q" is a "qu" tile) */
function newWordSnake(rows: string[]) {
  const s = wordSnake(
    dict,
    new TileSet(
      "bag",
      "abcdefghijklmnop".split("").map((l) => new Tile([l])),
    ),
    { size: rows.length, timeLimit: 0 },
  );
  const board = s.tileSets.find((set) => set.name === "board")!;
  board.tiles = rows
    .join("")
    .split("")
    .map((l) => new Tile([l === "Q" ? "qu" : l]));
  return { s, board };
}

const tiles = (segments: Segment[]) =>
  segments.map((seg) => (seg.tile ? seg.tile.index : null));

suite("spelling with tiles", () => {
  test("in wordsnake, tapping a tile adds it, and tapping it again takes it out", (t: TestContext) => {
    const { s } = newWordSnake(["cat", "eat", "xyz"]);
    let word: Segment[] = [];
    for (const index of [0, 1, 2]) {
      word = tapTile(s, word, { set: "board", index });
    }
    t.assert.strictEqual(inputOf(word), "cat");
    // the "a" again: out it goes, wherever it is in the word
    word = tapTile(s, word, { set: "board", index: 1 });
    t.assert.strictEqual(inputOf(word), "ct");
    t.assert.deepStrictEqual(tiles(word), [0, 2]);
    word = removeSegment(word, 0);
    t.assert.strictEqual(inputOf(word), "t");
  });

  test("in wordsnake, typed letters mark tiles, next to the last one where possible", (t: TestContext) => {
    const { s, board } = newWordSnake(["tax", "xxx", "xat"]);
    // the "a" next to the first "t", not the other one
    const word = typeText(s, [board], [], "tat");
    t.assert.strictEqual(inputOf(word), "tat");
    t.assert.deepStrictEqual(tiles(word), [0, 1, 8]);
    // letters with no tile left still go in, unmarked
    t.assert.deepStrictEqual(
      tiles(typeText(s, [board], word, "a")),
      [0, 1, 8, 7],
    );
    t.assert.deepStrictEqual(tiles(typeText(s, [board], word, "aa")), [
      0,
      1,
      8,
      7,
      null,
    ]);
  });

  test("in wordsnake, typing finds a path through adjacent tiles for the whole word", (t: TestContext) => {
    // the first "a" next to the "h" is a dead end: the "t" is only next to the other one
    const { s, board } = newWordSnake(["xxa", "xhx", "xat"]);
    const word = typeText(s, [board], [], "hat");
    t.assert.deepStrictEqual(tiles(word), [4, 7, 8]);
    // a tapped tile stays where it was tapped
    const tapped = tapTile(s, [], { set: "board", index: 4 });
    t.assert.deepStrictEqual(
      tiles(typeText(s, [board], tapped, "at")),
      [4, 7, 8],
    );
  });

  test("a qu tile is typed as two letters, and deleted one at a time", (t: TestContext) => {
    const { s, board } = newWordSnake(["Qit", "xxx", "xxx"]);
    let word = typeText(s, [board], [], "quit");
    t.assert.deepStrictEqual(
      word.map((seg) => seg.text),
      ["qu", "i", "t"],
    );
    t.assert.deepStrictEqual(tiles(word), [0, 1, 2]);
    word = backspace(backspace(backspace(word)));
    t.assert.deepStrictEqual(word, [
      { text: "q", tile: { set: "board", index: 0 } },
    ]);
    t.assert.deepStrictEqual(backspace(word), []);
  });

  test("in wordguess, keys can be used again, so tapping twice types twice", (t: TestContext) => {
    const s = wordGuess(dict, { answer: "tea", length: 3 });
    const e = s.tileSets
      .find((set) => set.name === "keyboard")!
      .tiles.findIndex((tile) => tile.values[0] === "e");
    let word = tapTile(s, [], { set: "keyboard", index: e });
    word = tapTile(s, word, { set: "keyboard", index: e });
    t.assert.strictEqual(inputOf(word), "ee");
    t.assert.deepStrictEqual(tiles(word), [null, null]);
    t.assert.ok(word.every((seg) => !seg.tapped));
    t.assert.deepStrictEqual(tiles(typeText(s, [], word, "t")), [
      null,
      null,
      null,
    ]);
  });
});
