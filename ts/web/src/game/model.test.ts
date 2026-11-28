import test, { suite, TestContext } from "node:test";
import {
  BasicDictionary,
  wordRush,
  builtinGames,
  makeGame,
  wordSnake,
  Repl,
  gridWords,
  State,
  Tile,
  TileSet,
  wordGuess,
  wordSearch,
} from "@motli/core";
import {
  canLift,
  liftCommand,
  lineBetween,
  modeOf,
  Pending,
  placementCommand,
  tableau,
  tapSelection,
} from "./model";

const dict = new BasicDictionary(
  ["cat", "cats", "at", "act", "tac"].map((word) => ({ word })),
);
const bag = (letters: string) =>
  new TileSet(
    "bag",
    letters.split("").map((l) => new Tile([l], { score: 1 })),
  );

function newGridWords(players?: string[]) {
  const s = gridWords(dict, bag("abcdefghijklmnopqrstuvwxyz".repeat(4)), {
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
    const s = newGridWords();
    const p = pending(s, "hand", [7, 7, 0], [7, 8, 1], [7, 9, 2]);
    t.assert.deepStrictEqual(placementCommand(s, p), { input: "cat 8h" });
  });

  test("spells tiles in a column as a word down, in any order dropped", (t: TestContext) => {
    const s = newGridWords();
    const p = pending(s, "hand", [9, 7, 2], [7, 7, 0], [8, 7, 1]);
    t.assert.deepStrictEqual(placementCommand(s, p), { input: "cat h8" });
  });

  test("includes tiles already on the board, and plays through the repl", (t: TestContext) => {
    const r = new Repl(newGridWords());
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

  test("spells tiles along a diagonal, in games where words run diagonally", (t: TestContext) => {
    const s = makeGame(
      builtinGames().require("gridwords"),
      {
        dictionary: dict,
        tiles: bag("abcdefghijklmnopqrstuvwxyz".repeat(4)),
      },
      { options: { diagonals: true } },
    );
    s.tileSets.find((set) => set.name === "hand")!.tiles = "catsxyz"
      .split("")
      .map((l) => new Tile([l], { score: 1 }));
    // down and to the right, then up and to the right
    t.assert.deepStrictEqual(
      placementCommand(s, pending(s, "hand", [7, 7, 0], [8, 8, 1], [9, 9, 2])),
      { input: "cat 8h\\" },
    );
    t.assert.deepStrictEqual(
      placementCommand(s, pending(s, "hand", [9, 5, 0], [8, 6, 1], [7, 7, 2])),
      { input: "cat 10f/" },
    );
    const r = new Repl(s);
    r.handleInput("cat 8h\\");
    t.assert.deepStrictEqual(r.state.invalidities, []);
  });

  test("explains placements that can't be played", (t: TestContext) => {
    const s = newGridWords();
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
    const s = gridWords(dict, bag("abcdefghijklmnopqrstuvwxyz".repeat(4)), {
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

  test("lifts tiles back in wordrush", (t: TestContext) => {
    const s = wordRush(dict, bag("cat".repeat(30)));
    t.assert.ok(canLift(s));
    t.assert.ok(!canLift(newGridWords()));
    const grid = s.tileSets.find((set) => set.name === "grid")!;
    t.assert.strictEqual(liftCommand(grid, grid.indexOf(12, 12)), "/lift 13m");
  });
});

suite("table layout", () => {
  test("sorts sets by role, hiding other players' racks", (t: TestContext) => {
    const s = newGridWords(["ann", "bob"]);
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

    const w = tableau(wordGuess(dict, { answer: "cat", length: 3 }));
    t.assert.deepStrictEqual(
      w.boards.map((b) => b.name),
      ["board"],
    );
    t.assert.deepStrictEqual(
      w.racks.map((b) => b.name),
      ["keyboard"],
    );

    // marks of how many letters are right go beside the board, not as a board of their own
    const counted = tableau(
      wordGuess(dict, { answer: "cat", length: 3, marks: "counts" }),
    );
    t.assert.deepStrictEqual(
      counted.boards.map((b) => b.name),
      ["board"],
    );
    t.assert.strictEqual(counted.beside.get("board")?.name, "marks");
  });

  test("picks how each game is played with a pointer", (t: TestContext) => {
    const letters = bag("abcdefghijklmnopqrstuvwxyz".repeat(4));
    t.assert.strictEqual(modeOf(newGridWords()), "place");
    t.assert.strictEqual(modeOf(wordRush(dict, letters)), "place");
    t.assert.strictEqual(
      modeOf(wordSearch(dict, letters, { words: ["cat"] })),
      "select",
    );
    t.assert.strictEqual(modeOf(wordSnake(dict, letters)), "spell");
    t.assert.strictEqual(modeOf(wordGuess(dict, { length: 3 })), "spell");
  });
});

suite("board layout", () => {
  test("crops wordrush grids around the tiles", async (t: TestContext) => {
    const { gridLayout } = await import("./layout");
    const s = wordRush(dict, bag("cat".repeat(30)));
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
    const s = gridWords(dict, bag("abc".repeat(30)), {
      dimensions: 3,
      size: 5,
    });
    const l = gridLayout(board(s));
    t.assert.deepStrictEqual([l.cols, l.rows], [29, 5]);
    // (x 1, y 2, layer 3): six cells along per layer
    t.assert.deepStrictEqual(
      l.cells.find((c) => c.index === 1 + 2 * 5 + 3 * 25),
      { index: 1 + 2 * 5 + 3 * 25, x: 19, y: 2 },
    );
  });
});

suite("word search selection", () => {
  // 4 by 4, cell = row * 4 + col
  const grid = new TileSet(
    "grid",
    Array.from({ length: 16 }, () => new Tile(["a"])),
    [4, 4],
  );

  test("lines run across, down and diagonally", (t: TestContext) => {
    t.assert.deepStrictEqual(lineBetween(grid, 0, 3), [0, 1, 2, 3]);
    t.assert.deepStrictEqual(lineBetween(grid, 12, 0), [12, 8, 4, 0]);
    t.assert.deepStrictEqual(lineBetween(grid, 15, 5), [15, 10, 5]);
    t.assert.deepStrictEqual(lineBetween(grid, 3, 9), [3, 6, 9]);
    t.assert.deepStrictEqual(lineBetween(grid, 0, 0), [0]);
    t.assert.strictEqual(lineBetween(grid, 0, 6), undefined);
  });

  test("tapping letters one at a time spells a word", (t: TestContext) => {
    let sel: number[] = [];
    for (const cell of [0, 5, 10]) {
      sel = tapSelection(grid, sel, cell);
    }
    t.assert.deepStrictEqual(sel, [0, 10]);
  });

  test("tapping a letter that isn't next starts a new word", (t: TestContext) => {
    t.assert.deepStrictEqual(tapSelection(grid, [0], 3), [3]);
    t.assert.deepStrictEqual(tapSelection(grid, [0, 2], 1), [1]);
    t.assert.deepStrictEqual(tapSelection(grid, [0, 1], 5), [5]);
    t.assert.deepStrictEqual(tapSelection(grid, [0, 2], 6), [6]);
    t.assert.deepStrictEqual(tapSelection(grid, [0, 2], 0), [0]);
  });

  test("tapping the end takes it back a letter", (t: TestContext) => {
    t.assert.deepStrictEqual(tapSelection(grid, [0, 2], 2), [0, 1]);
    t.assert.deepStrictEqual(tapSelection(grid, [0, 1], 1), [0]);
    t.assert.deepStrictEqual(tapSelection(grid, [0], 0), []);
  });
});
