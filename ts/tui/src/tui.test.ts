import test, { suite, TestContext } from "node:test";
import {
  BasicDictionary,
  wordRush,
  Repl,
  gridWords,
  State,
  Tile,
  TileSet,
  wordGuess,
} from "@motli/core";
import { fit, truncate, visibleWidth, wrap } from "./ansi";
import { composeFrame, initialUi, UiState } from "./layout";
import { handleKey, History } from "./keys";

const dict = new BasicDictionary(
  ["crane", "slate", "cat", "at"].map((word) => ({ word })),
);
const bag = (letters: string) =>
  new TileSet(
    "bag",
    letters.split("").map((l) => new Tile([l], { score: 1 })),
  );

function frameText(s: State, ui: Partial<UiState>, cols: number, rows: number) {
  return composeFrame(s, { ...initialUi(), ...ui }, cols, rows);
}

suite("ansi", () => {
  // literal escapes, since styleText leaves out colors when not writing to a terminal
  const red = "\x1b[31mhello\x1b[39m";
  test("measures without color codes", (t: TestContext) => {
    t.assert.strictEqual(visibleWidth(red), 5);
    t.assert.strictEqual(visibleWidth("· ₁₂"), 4);
  });
  test("truncates and pads to a visible width, keeping colors", (t: TestContext) => {
    t.assert.strictEqual(visibleWidth(truncate(red, 3)), 3);
    t.assert.ok(truncate(red, 3).startsWith("\x1b["));
    t.assert.strictEqual(visibleWidth(fit(red, 8)), 8);
    t.assert.strictEqual(visibleWidth(fit("abcdefghij", 4)), 4);
  });
  test("wraps on spaces, splitting long words", (t: TestContext) => {
    t.assert.deepStrictEqual(wrap("the quick brown fox", 9), [
      "the quick",
      "brown fox",
    ]);
    t.assert.deepStrictEqual(wrap("abcdefgh", 3), ["abc", "def", "gh"]);
    t.assert.deepStrictEqual(wrap("a\nb", 5), ["a", "b"]);
  });
});

suite("tui layout", () => {
  test("always fills exactly the screen, without overflowing it", (t: TestContext) => {
    const games = [
      wordGuess(dict, { answer: "slate" }),
      gridWords(dict, bag("abcdefghijklmnopqrstuvwxyz")),
      gridWords(dict, bag("abcdefghijklmnopqrstuvwxyz"), {
        dimensions: 3,
        size: 7,
      }),
      wordRush(dict, bag("abcdefghijklmnopqrstuvwxyz")),
    ];
    for (const s of games) {
      for (const [cols, rows] of [
        [120, 40],
        [80, 24],
        [40, 12],
      ]) {
        const { lines, cursor } = frameText(s, {}, cols, rows);
        t.assert.strictEqual(lines.length, rows, `${s.game} ${cols}x${rows}`);
        for (const line of lines) {
          t.assert.ok(
            visibleWidth(line) <= cols,
            `${s.game} line too wide: ${line}`,
          );
        }
        t.assert.strictEqual(cursor[0], rows - 1);
      }
    }
  });

  test("puts the log beside the board when there's room, and under it otherwise", (t: TestContext) => {
    const s = new Repl(wordGuess(dict, { answer: "slate" }));
    s.handleInput("crane");
    const ui = { log: ["> crane", "a message from the log"] };

    const wide = frameText(s.state, ui, 100, 20).lines;
    const wideRow = wide.findIndex((l) => l.includes("a message from the log"));
    t.assert.ok(wideRow > 0);
    // in a column to the right of the board
    const boardColumn =
      wide.find((l) => l.includes("[C]"))?.indexOf("[C]") ?? -1;
    t.assert.ok(boardColumn >= 0);
    t.assert.ok(wide[wideRow].indexOf("a message") > boardColumn + 19);

    const narrow = frameText(s.state, ui, 30, 24).lines;
    const narrowRow = narrow.findIndex((l) => l.includes("a message"));
    t.assert.ok(narrowRow > 0);
    t.assert.ok(!narrow[narrowRow].includes("["));
    t.assert.ok(narrow.some((l) => l.includes("─")));
  });

  test("centers the board and log", (t: TestContext) => {
    const s = wordGuess(dict, { answer: "slate" });
    // wordguess's board is 19 columns wide, then a gap of 3 and a log 48 wide
    const blockWidth = 19 + 3 + 48;
    for (const cols of [140, 121]) {
      const { lines, cursor } = frameText(s, {}, cols, 40);
      const main = lines.slice(1, -2);
      const rows = main
        .map((line, row) => ({ row, line }))
        .filter(({ line }) => /\[ \]|Q W|A S|Z X/.test(line));
      const left = Math.floor((cols - blockWidth) / 2);
      for (const { line } of rows) {
        t.assert.strictEqual(
          line.length - line.trimStart().length,
          left,
          `${cols} cols`,
        );
      }
      // the board is vertically centered too
      const topMargin = rows[0].row;
      const bottomMargin = main.length - 1 - rows[rows.length - 1].row;
      t.assert.ok(
        Math.abs(topMargin - bottomMargin) <= 1,
        `top ${topMargin} bottom ${bottomMargin}`,
      );
      // the prompt lines up with the block
      t.assert.strictEqual(cursor[1], left + 2);
    }
  });

  test("scrolls boards taller than the screen", (t: TestContext) => {
    const s = gridWords(dict, bag("abcdefghijklmnopqrstuvwxyz"));
    const top = frameText(s, {}, 120, 12);
    t.assert.ok(top.maxScroll > 0);
    t.assert.ok(top.lines[1].includes("↓"));
    t.assert.ok(top.lines[1].includes("PgUp/PgDn"));
    const scrolled = frameText(s, { scroll: top.maxScroll }, 120, 12);
    t.assert.ok(scrolled.lines[1].includes("↑"));
    t.assert.notDeepStrictEqual(scrolled.lines, top.lines);
    // scrolling past the end is clamped
    t.assert.deepStrictEqual(
      frameText(s, { scroll: 1000 }, 120, 12).lines,
      scrolled.lines,
    );
  });

  test("shows scores, choices, the help overlay, and hides racks when handing over", (t: TestContext) => {
    const r = new Repl(
      gridWords(dict, bag("cataaaaaaaaaaaaaaaaaa"), {
        players: ["ann", "bob"],
      }),
    );
    r.state.tileSets.find((set) => set.name === "hand:0")!.tiles = "catxxxx"
      .split("")
      .map((l) => new Tile([l], { score: 1 }));
    r.handleInput("cat");
    let lines = frameText(r.state, {}, 120, 40).lines;
    t.assert.ok(lines[0].includes("ann: 0") && lines[0].includes("bob: 0"));
    t.assert.ok(lines.some((l) => l.includes("1)")));
    t.assert.ok(lines.some((l) => l.includes("ann's rack")));

    lines = frameText(r.state, { handOver: "bob" }, 120, 40).lines;
    t.assert.ok(!lines.some((l) => l.includes("rack")));
    t.assert.ok(lines.some((l) => l.includes("Pass to bob")));

    lines = frameText(r.state, { showHelp: true }, 120, 40).lines;
    t.assert.ok(lines.some((l) => l.includes("/swap")));
    t.assert.ok(!lines.some((l) => l.includes("ann's rack")));
  });

  test("shows the time left in the title bar", (t: TestContext) => {
    const s = wordGuess(dict, { answer: "slate" });
    t.assert.ok(
      frameText(s, { clock: "1:05" }, 80, 20).lines[0].includes("1:05 left"),
    );
    t.assert.ok(!frameText(s, {}, 80, 20).lines[0].includes("left"));
  });

  test("shortens the hints to fit narrow terminals", (t: TestContext) => {
    const s = wordGuess(dict, { answer: "slate" });
    t.assert.ok(frameText(s, {}, 120, 20).lines[18].includes("Ctrl-C quit"));
    t.assert.ok(frameText(s, {}, 40, 20).lines[18].includes("Ctrl-C quit"));
    t.assert.ok(frameText(s, {}, 25, 20).lines[18].includes("/help"));
  });

  test("keeps the cursor on screen for long input", (t: TestContext) => {
    const s = wordGuess(dict, { answer: "slate" });
    const input = "x".repeat(100);
    const { cursor, lines } = frameText(s, { input, cursor: 100 }, 40, 10);
    t.assert.ok(cursor[1] < 40);
    t.assert.ok(visibleWidth(lines[9]) <= 40);
  });
});

suite("tui keys", () => {
  const key = (name: string, extra = {}) => ({ name, ...extra });
  const typed = (s: string) => ({ sequence: s, name: s });

  function typeAll(text: string, history: History = { lines: [], index: 0 }) {
    let ui = initialUi();
    for (const c of text) {
      ui = handleKey(ui, typed(c), history, 10, 0).ui;
    }
    return ui;
  }

  test("types, edits, and submits", (t: TestContext) => {
    const history: History = { lines: [], index: 0 };
    let ui = typeAll("cat", history);
    t.assert.strictEqual(ui.input, "cat");
    ui = handleKey(ui, key("left"), history, 10, 0).ui;
    ui = handleKey(ui, key("backspace"), history, 10, 0).ui;
    t.assert.deepStrictEqual([ui.input, ui.cursor], ["ct", 1]);
    ui = handleKey(ui, typed("o"), history, 10, 0).ui;
    t.assert.strictEqual(ui.input, "cot");
    const result = handleKey(ui, key("return"), history, 10, 0);
    t.assert.strictEqual(result.submit, "cot");
    t.assert.strictEqual(result.ui.input, "");
    t.assert.deepStrictEqual(history.lines, ["cot"]);
    t.assert.strictEqual(
      handleKey(ui, key("u", { ctrl: true }), history, 10, 0).ui.input,
      "",
    );
    t.assert.ok(handleKey(ui, key("c", { ctrl: true }), history, 10, 0).quit);
  });

  test("recalls history and scrolls", (t: TestContext) => {
    const history: History = { lines: ["first", "second"], index: 2 };
    let ui = initialUi();
    ui = handleKey(ui, key("up"), history, 10, 0).ui;
    t.assert.strictEqual(ui.input, "second");
    ui = handleKey(ui, key("up"), history, 10, 0).ui;
    t.assert.strictEqual(ui.input, "first");
    ui = handleKey(ui, key("down"), history, 10, 0).ui;
    ui = handleKey(ui, key("down"), history, 10, 0).ui;
    t.assert.strictEqual(ui.input, "");

    ui = handleKey(ui, key("pagedown"), history, 10, 15).ui;
    t.assert.strictEqual(ui.scroll, 10);
    ui = handleKey(ui, key("pagedown"), history, 10, 15).ui;
    t.assert.strictEqual(ui.scroll, 15);
    ui = handleKey(ui, key("pageup"), history, 10, 15).ui;
    t.assert.strictEqual(ui.scroll, 5);
  });
});
