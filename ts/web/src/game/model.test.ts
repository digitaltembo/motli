import test, { suite, TestContext } from "node:test";
import {
  BasicDictionary,
  bananagrams,
  Repl,
  scrabble,
  State,
  Tile,
  TileSet,
  wordle,
} from "@motli/core";
import {
  canLift,
  liftCommand,
  modeOf,
  Pending,
  placementCommand,
  tableau,
} from "./model";

const dict = new BasicDictionary(
  ["cat", "cats", "at", "act", "tac"].map((word) => ({ word })),
);
const bag = (letters: string) =>
  new TileSet(
    "bag",
    letters.split("").map((l) => new Tile([l], { score: 1 })),
  );

function newScrabble(players?: string[]) {
  const s = scrabble(dict, bag("abcdefghijklmnopqrstuvwxyz".repeat(4)), {
    players,
  });
  const hand = s.tileSets.find(
    (t) => t.name === (players ? "hand:0" : "hand"),
  )!;
  hand.tiles = "catsxyz".split("").map((l) => new Tile([l], { score: 1 }));
  return s;
}

const board = (s: State) => s.tileSets.find((t) => t.name === "board")!;
/** The cell at row and column (0-indexed) */
const cell = (s: State, row: number, col: number) => board(s).indexOf(row, col);
const pending = (
  s: State,
  rack: string,
  ...placements: [row: number, col: number, index: number][]
): Pending[] =>
  placements.map(([row, col, index]) => ({
    board: "board",
    cell: cell(s, row, col),
    rack,
    index,
  }));

suite("playing dragged tiles", () => {
  test("spells tiles in a row as a word across", (t: TestContext) => {
    const s = newScrabble();
    const p = pending(s, "hand", [7, 7, 0], [7, 8, 1], [7, 9, 2]);
    t.assert.deepStrictEqual(placementCommand(s, p), { input: "cat 8h" });
  });

  test("spells tiles in a column as a word down, in any order dropped", (t: TestContext) => {
    const s = newScrabble();
    const p = pending(s, "hand", [9, 7, 2], [7, 7, 0], [8, 7, 1]);
    t.assert.deepStrictEqual(placementCommand(s, p), { input: "cat h8" });
  });

  test("includes tiles already on the board, and plays through the repl", (t: TestContext) => {
    const r = new Repl(newScrabble());
    r.handleInput("cat 8h");
    t.assert.strictEqual(r.state.invalidities.length, 0);
    // an "s" on the end of cat: a single tile joins the word across
    const hand = r.state.tileSets.find((set) => set.name === "hand")!;
    const s = hand.tiles.findIndex((tile) => tile.values[0] === "s");
    const p = pending(r.state, "hand", [7, 10, s]);
    t.assert.deepStrictEqual(placementCommand(r.state, p), {
      input: "cats 8h",
    });
  });

  test("explains placements that can't be played", (t: TestContext) => {
    const s = newScrabble();
    t.assert.match(
      (
        placementCommand(s, pending(s, "hand", [7, 7, 0], [8, 8, 1])) as {
          error: string;
        }
      ).error,
      /one line/,
    );
    t.assert.match(
      (
        placementCommand(s, pending(s, "hand", [7, 7, 0], [7, 9, 1])) as {
          error: string;
        }
      ).error,
      /gap/,
    );
    t.assert.ok("error" in placementCommand(s, []));
  });

  test("writes positions on boards of more dimensions", (t: TestContext) => {
    const s = scrabble(dict, bag("abcdefghijklmnopqrstuvwxyz".repeat(4)), {
      dimensions: 3,
      size: 5,
    });
    s.tileSets.find((set) => set.name === "hand")!.tiles = "cat"
      .split("")
      .map((l) => new Tile([l], { score: 1 }));
    const b = board(s);
    // along the third axis, starting at (2, 2, 1) 0-indexed
    const at = (x: number, y: number, z: number) => x + y * 5 + z * 25;
    const p: Pending[] = [1, 2, 3].map((z, i) => ({
      board: b.name,
      cell: at(2, 2, z),
      rack: "hand",
      index: i,
    }));
    t.assert.deepStrictEqual(placementCommand(s, p), { input: "cat 3,3,2z" });
  });

  test("lifts tiles back in bananagrams", (t: TestContext) => {
    const s = bananagrams(dict, bag("cat".repeat(30)));
    t.assert.ok(canLift(s));
    t.assert.ok(!canLift(newScrabble()));
    const grid = s.tileSets.find((set) => set.name === "grid")!;
    t.assert.strictEqual(liftCommand(grid, grid.indexOf(12, 12)), "/lift 13m");
  });
});

suite("table layout", () => {
  test("sorts sets by role, hiding other players' racks", (t: TestContext) => {
    const s = newScrabble(["ann", "bob"]);
    const mine = tableau(s, 0);
    t.assert.deepStrictEqual(
      mine.boards.map((b) => b.name),
      ["board"],
    );
    t.assert.deepStrictEqual(
      mine.racks.map((b) => b.name),
      ["hand:0"],
    );
    t.assert.deepStrictEqual(
      mine.counts.map((c) => c.title),
      ["bag"],
    );
    t.assert.deepStrictEqual(
      tableau(s, 1).racks.map((b) => b.name),
      ["hand:1"],
    );

    const w = tableau(wordle(dict, { answer: "cat", length: 3 }));
    t.assert.deepStrictEqual(
      w.boards.map((b) => b.name),
      ["board"],
    );
    t.assert.deepStrictEqual(
      w.racks.map((b) => b.name),
      ["keyboard"],
    );
  });

  test("picks how each game is played with a pointer", (t: TestContext) => {
    t.assert.strictEqual(modeOf("scrabble"), "place");
    t.assert.strictEqual(modeOf("bananagrams"), "place");
    t.assert.strictEqual(modeOf("word-search"), "select");
    t.assert.strictEqual(modeOf("boggle"), "spell");
  });
});

suite("board layout", () => {
  test("crops bananagrams grids around the tiles", async (t: TestContext) => {
    const { gridLayout } = await import("./layout");
    const s = bananagrams(dict, bag("cat".repeat(30)));
    const grid = s.tileSets.find((set) => set.name === "grid")!;
    const empty = gridLayout(grid);
    t.assert.strictEqual(empty.cols, 9);
    t.assert.strictEqual(empty.cells.length, 81);
    grid.tiles[grid.indexOf(12, 3)] = new Tile(["c"]);
    const one = gridLayout(grid);
    // two cells of margin, and grown to 9 wide
    t.assert.deepStrictEqual([one.cols, one.rows], [9, 9]);
    t.assert.ok(one.cells.some((c) => c.index === grid.indexOf(12, 3)));
  });

  test("lays boards of 3 dimensions out as slices side by side", async (t: TestContext) => {
    const { gridLayout } = await import("./layout");
    const s = scrabble(dict, bag("abc".repeat(30)), { dimensions: 3, size: 5 });
    const l = gridLayout(board(s));
    t.assert.deepStrictEqual([l.cols, l.rows], [29, 5]);
    // (x 1, y 2, layer 3): six cells along per layer
    t.assert.deepStrictEqual(
      l.cells.find((c) => c.index === 1 + 2 * 5 + 3 * 25),
      { index: 1 + 2 * 5 + 3 * 25, x: 19, y: 2 },
    );
  });
});
