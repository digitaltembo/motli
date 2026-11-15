import test, { suite, TestContext } from "node:test";
import {
  BUILTIN_GAME_FILES,
  BasicDictionary,
  Tile,
  TileSet,
} from "@motli/core";
import { cursorContext, lineInfo, lineOf } from "./yamlPaths";
import { checkGame, schema } from "./validate";
import { readFileSync } from "node:fs";
import { VALIDATOR_FILE, validatorSource } from "./compileValidator";

const GRIDWORDS = BUILTIN_GAME_FILES["gridwords.yaml"];
const lines = GRIDWORDS.split("\n");
const lineWith = (text: string, from = 0) =>
  lines.findIndex((l, i) => i >= from && l.includes(text));

const data = {
  dictionary: new BasicDictionary(
    ["cat", "cats", "act", "tea", "seat"].map((word) => ({ word })),
  ),
  tiles: new TileSet(
    "bag",
    "catseatabcdefghijklmnopqrstuvwxyz"
      .repeat(4)
      .split("")
      .map((l) => new Tile([l], { score: 1 })),
  ),
};

suite("the compiled validator", () => {
  test("is current with the game file schema", (t: TestContext) => {
    t.assert.strictEqual(
      readFileSync(VALIDATOR_FILE, "utf8"),
      validatorSource(),
      "run npm run validator -w @motli/web",
    );
  });
});

suite("finding things in game files", () => {
  test("knows the path of every key, through indentation and block text", (t: TestContext) => {
    const info = lineInfo(GRIDWORDS);
    const check = lineWith("check:");
    t.assert.deepStrictEqual(info[check].path, ["turn", "play", "check"]);
    t.assert.deepStrictEqual(info[check + 1].path, [
      "turn",
      "play",
      "check",
      "connected",
    ]);
    t.assert.strictEqual(
      lineOf(info, ["turn", "play", "check", "real-words"]),
      check + 2,
    );
    // a missing key is placed at its nearest parent that's there
    t.assert.strictEqual(
      lineOf(info, ["turn", "play", "check", "nope"]),
      check,
    );
    const DRAWN = [
      "table:",
      "  board:",
      "    layout: |",
      "      Q....t",
      "      ....t.",
      "      ...t.D",
      "      ..t.D.",
      "      .t.D.d",
      "      t.D.dD",
      "    mirror: true",
    ].join("\n");
    const drawn = lineInfo(DRAWN);
    const text = DRAWN.split("\n");
    const q = text.findIndex((l) => l.trim() === "Q....t");
    t.assert.strictEqual(drawn[q].key, undefined);
    t.assert.deepStrictEqual(drawn[q + 6].path, ["table", "board", "mirror"]);
  });

  test("knows what the cursor's in", (t: TestContext) => {
    const info = lineInfo(GRIDWORDS);
    const check = lineWith("check:");
    // on an open key: things go inside it
    t.assert.deepStrictEqual(cursorContext(info, GRIDWORDS, check, 6), {
      path: ["turn", "play", "check"],
      parent: ["turn", "play", "check"],
      indent: 6,
      fillLine: false,
    });
    // a blank line, indented into check
    const text = GRIDWORDS.replace(
      "      real-words:\n",
      "      real-words:\n\n",
    );
    const blank = lineWith("real-words:") + 1;
    t.assert.deepStrictEqual(
      cursorContext(lineInfo(text), text, blank, 6).parent,
      ["turn", "play", "check"],
    );
    t.assert.deepStrictEqual(
      cursorContext(lineInfo(text), text, blank, 0).parent,
      [],
    );
  });

  test("hints come from the schema's descriptions", (t: TestContext) => {
    const { nav } = schema();
    const check = nav.hint(["turn", "play", "check"]);
    t.assert.match(check.description!, /what a play must satisfy/i);
    t.assert.ok(check.keys.some((k) => k.key === "min-length"));
    t.assert.ok(!check.keys.some((k) => k.key === "bag"));
    const order = nav.hint(["turns", "order"]);
    t.assert.deepStrictEqual(order.values, ["rotate", "together"]);
    t.assert.strictEqual(order.default, "rotate");
    const length = nav.hint(["turn", "play", "check", "min-length", "length"]);
    t.assert.strictEqual(length.default, 3);
    t.assert.strictEqual(length.type, "a number or text");
    t.assert.ok(nav.hint([]).keys.some((k) => k.key === "schema"));
  });
});

suite("checking game files", () => {
  const problems = (text: string) =>
    checkGame(text, data).problems.map((p) => [p.line, p.message]);

  test("every built-in game is fine", (t: TestContext) => {
    for (const [file, text] of Object.entries(BUILTIN_GAME_FILES)) {
      if (file !== "mixwords.yaml" && file !== "wordguess.yaml") {
        t.assert.deepStrictEqual(problems(text), [], file);
      }
      t.assert.deepStrictEqual(checkGame(text).problems, [], file);
    }
  });

  test("mistakes are explained plainly, on their lines", (t: TestContext) => {
    const check = lineWith("check:");
    t.assert.deepStrictEqual(
      problems(GRIDWORDS.replace("      real-words:", "      real-word:")),
      [
        [
          check + 2,
          "turn.play.check.real-word: there's no real-word here (what can go here: real-words, min-length, connected, whole-grid, uses-letter, not-repeated, hidden-word)",
        ],
      ],
    );
    t.assert.deepStrictEqual(
      problems(GRIDWORDS.replace("        from: hand", "        form: hand")),
      [
        [
          lineWith("from: hand"),
          'turn.play.make.place.form: unknown key "form" (what can go here: from, to, lines, diagonals, center-first, max-choices)',
        ],
      ],
    );
    t.assert.deepStrictEqual(
      problems(GRIDWORDS.replace("  order: rotate", "  order: sometimes")),
      [[lineWith("order:"), "turns.order: should be one of: rotate, together"]],
    );
    t.assert.deepStrictEqual(
      problems(
        GRIDWORDS.replace("      min-in-bag: 7", "      min-in-bag: many"),
      ),
      [
        [
          lineWith("min-in-bag"),
          "turn.instead.swap.min-in-bag: should be a number",
        ],
      ],
    );
    // components under another name are checked as the one they use
    const alias = (yaml: string) =>
      problems(GRIDWORDS.replace("      real-words:", `      ${yaml}`));
    t.assert.deepStrictEqual(alias("words: { use: real-words }"), []);
    t.assert.deepStrictEqual(alias("long: { use: min-length, length: 4 }"), []);
    t.assert.deepStrictEqual(alias("long: { use: min-length, lenght: 4 }"), [
      [
        check + 2,
        'turn.play.check.long.lenght: unknown key "lenght" (what can go here: length)',
      ],
    ]);
    t.assert.deepStrictEqual(alias("long: { use: min-lenght }"), [
      [
        check + 2,
        "turn.play.check.long.use: there's no min-lenght here (what can go here: real-words, min-length, connected, whole-grid, uses-letter, not-repeated, hidden-word)",
      ],
    ]);
    t.assert.deepStrictEqual(
      problems(GRIDWORDS.replace("schema: 1", "schema: 2")),
      [[lineWith("schema: 1"), "schema: should be 1"]],
    );
    t.assert.deepStrictEqual(problems("id: [x"), [
      [
        0,
        "isn't valid YAML: unexpected end of the stream within a flow collection",
      ],
    ]);
  });

  test("what the schema can't check is caught by making the game", (t: TestContext) => {
    // spelling rather than placing, without place's diagonals option
    const text = GRIDWORDS.replace(
      "      place:\n        from: hand\n        to: board\n        diagonals: $diagonals\n",
      "      spell:\n        from: hand\n",
    ).replace(/\n {2}diagonals:\n(?: {4}.*\n)+/, "\n");
    const [[line, message]] = problems(text);
    t.assert.strictEqual(
      line,
      text.split("\n").findIndex((l) => l.includes("connected:")),
    );
    t.assert.match(
      message as string,
      /connected \(which goes with place\) needs/,
    );
    t.assert.deepStrictEqual(
      problems(
        GRIDWORDS.replace("    layout: $layout\n", "    layout: standard\n"),
      ),
      [
        [
          lineWith("layout:", lineWith("options:")),
          "gridwords: option layout isn't used by any component",
        ],
      ],
    );
  });
});
