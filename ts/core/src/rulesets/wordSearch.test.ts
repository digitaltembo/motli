import test, { suite, TestContext } from "node:test";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import { hideWords, wordSearch } from "./rulesets";
import { TILE_COLOR } from "../TileSet";
import { State } from "../types";

const dict = dictionary("cat", "dog", "bird", "fish", "horse");

/** 1-indexed row and column letter of a grid index, in input notation */
function cell(s: State, index: number) {
  const g = tileSet(s, "grid");
  const [row, col] = g.coordsOf(index);
  return `${row + 1}${String.fromCharCode(97 + col)}`;
}

/** Finds the hidden word's cells by reading the grid, as a player would */
function locate(s: State, word: string): number[] {
  const g = tileSet(s, "grid");
  const n = g.width;
  for (let index = 0; index < g.length; index++) {
    for (const [dr, dc] of [
      [0, 1],
      [1, 0],
      [1, 1],
      [-1, 1],
      [0, -1],
      [-1, 0],
      [-1, -1],
      [1, -1],
    ]) {
      const [r, c] = g.coordsOf(index);
      const cells = [...word].map((_, i) => g.indexOf(r + dr * i, c + dc * i));
      if (
        cells.every((i, k) => i >= 0 && g.tiles[i].values[0] === word[k]) &&
        cells.length
      ) {
        return cells;
      }
    }
  }
  throw new Error(`${word} not in ${n}x${n} grid`);
}

suite("word search", () => {
  test("hides every word along straight lines", (t: TestContext) => {
    const { grid, hidden } = hideWords(
      ["horse", "bird", "fish", "dog", "cat"],
      8,
    );
    t.assert.strictEqual(hidden.length, 5);
    for (const { word, cells } of hidden) {
      t.assert.strictEqual(cells.map((i) => grid[i]).join(""), word);
    }
  });

  test("fills the grid and lists the words", (t: TestContext) => {
    const s = wordSearch(dict, bag("xyz"), {
      size: 8,
      words: ["horse", "bird", "cat"],
    });
    const grid = tileSet(s, "grid");
    t.assert.strictEqual(grid.length, 64);
    t.assert.ok(grid.tiles.every((tile) => tile.values[0]?.length === 1));
    t.assert.deepStrictEqual(
      tileSet(s, "list").tiles.map((tile) => tile.values[0]),
      ["bird", "cat", "horse"],
    );
  });

  test("marks words found by their first and last cells, in either order", (t: TestContext) => {
    let s = wordSearch(dict, bag("xyz"), { size: 8, words: ["horse", "bird"] });
    const horse = locate(s, "horse");
    const bird = locate(s, "bird");

    t.assert.deepStrictEqual(invalidKeys(play(s, "1a")), [
      "invalid.selectionFormat",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "1a 2c")), [
      "invalid.notStraight",
    ]);
    t.assert.deepStrictEqual(
      invalidKeys(play(s, `${cell(s, horse[0])} ${cell(s, horse[3])}`)),
      ["invalid.notHiddenWord"],
    );

    s = play(s, `${cell(s, horse[4])} ${cell(s, horse[0])}`);
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.foundHidden"]);
    t.assert.ok(
      horse.every(
        (i) => tileSet(s, "grid").tiles[i].colors[0] === TILE_COLOR.correct,
      ),
    );
    t.assert.strictEqual(
      tileSet(s, "list").tiles.find((tile) => tile.values[0] === "horse")
        ?.colors[0],
      TILE_COLOR.correct,
    );
    t.assert.deepStrictEqual(
      invalidKeys(play(s, `${cell(s, horse[0])} ${cell(s, horse[4])}`)),
      ["invalid.playAreaHasDuplicateWord"],
    );

    s = play(s, `${cell(s, bird[0])} ${cell(s, bird[3])}`);
    t.assert.ok(s.over);
    t.assert.strictEqual(s.score.value, 2);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.foundHidden",
      "message.foundAll",
    ]);
  });

  test("hints and giving up reveal words", (t: TestContext) => {
    let s = wordSearch(dict, bag("xyz"), { size: 8, words: ["horse", "bird"] });
    s = play(s, "/hint");
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordSearchHint"]);
    s = play(s, "/end");
    t.assert.ok(s.over);
    const bird = locate(s, "bird");
    t.assert.ok(
      bird.every(
        (i) => tileSet(s, "grid").tiles[i].colors[0] === TILE_COLOR.present,
      ),
    );
  });
});
