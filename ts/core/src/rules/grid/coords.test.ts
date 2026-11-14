import test, { suite, TestContext } from "node:test";
import { Tile, TileSet } from "../../TileSet";
import {
  allRuns,
  formatPosition,
  isConnected,
  parsePosition,
  runsFormedBy,
  spell,
} from "./coords";

function grid(...rowStrings: string[]) {
  const set = new TileSet(
    "grid",
    rowStrings
      .join("")
      .split("")
      .map((c) => (c === "." ? Tile.empty() : new Tile([c]))),
  );
  set.dimensions = [rowStrings[0].length];
  return set;
}

suite("grid coordinates", () => {
  test("parses across and down notation", (t: TestContext) => {
    t.assert.deepStrictEqual(parsePosition("8h"), {
      row: 7,
      col: 7,
      direction: "across",
    });
    t.assert.deepStrictEqual(parsePosition("H8"), {
      row: 7,
      col: 7,
      direction: "down",
    });
    t.assert.deepStrictEqual(parsePosition("12a"), {
      row: 11,
      col: 0,
      direction: "across",
    });
    t.assert.strictEqual(parsePosition("hh"), null);
    t.assert.strictEqual(parsePosition(""), null);
    t.assert.strictEqual(
      formatPosition({ row: 7, col: 7, direction: "down" }),
      "h8",
    );
  });

  test("finds every word on the grid", (t: TestContext) => {
    const g = grid("cat.", "a...", "b.ox");
    t.assert.deepStrictEqual(
      allRuns(g)
        .map((r) => spell(g, r))
        .sort(),
      ["cab", "cat", "ox"],
    );
    t.assert.strictEqual(isConnected(g), false);
    t.assert.strictEqual(isConnected(grid("cat.", "a...", "bo..")), true);
  });

  test("finds the words formed by newly placed tiles", (t: TestContext) => {
    const g = grid("cat.", "a...", "bat.");
    // placing "a" at row 2 col 1 makes "aa" across and "aaa" down
    const placed = [g.indexOf(1, 1)];
    g.swapIn(new Tile(["a"]), placed[0]);
    t.assert.deepStrictEqual(
      runsFormedBy(g, placed)
        .map((r) => spell(g, r))
        .sort(),
      ["aa", "aaa"],
    );
  });
});
