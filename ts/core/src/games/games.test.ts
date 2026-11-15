import test, { suite, TestContext } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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
import { Tile, TileSet } from "../TileSet";
import {
  builtinGames,
  GameLibrary,
  makeGame,
  needsTiles,
  optionValues,
} from ".";
import { BUILTIN_GAME_FILES } from "./builtin";
import {
  builtinSource,
  componentReference,
  gameFiles,
  GAMES_DIR,
  schemaSource,
} from "./files";
import { gameSchema } from "./schema";
import Ajv from "ajv";
import { load } from "js-yaml";
import { gameMaker, parseGameConfig } from "../net/games";
import { handledEvent } from "../rules/utils";

const dict = dictionary(
  "cat",
  "cats",
  "act",
  "at",
  "ta",
  "tac",
  "tact",
  "tea",
  "eat",
  "ate",
  "seat",
  "teat",
  "tote",
  "toot",
  "otto",
  "toto",
);
const tiles = bag("catseatotoeatcatsabcdefghijklmnopqrstuvwxyz".repeat(3));
const data = { dictionary: dict, tiles, answers: dict };

/** A grid of the letters, row by row */
function grid(letters: string, size: number) {
  return new TileSet(
    "board",
    letters.split("").map((l) => new Tile([l])),
    [size],
  );
}

suite("game definitions", () => {
  test("the built-in games are bundled from games/, and the component reference is current", (t: TestContext) => {
    t.assert.deepStrictEqual(BUILTIN_GAME_FILES, gameFiles());
    t.assert.strictEqual(
      readFileSync(join(__dirname, "builtin.ts"), "utf8"),
      builtinSource(),
      "run npm run games -w @motli/core",
    );
    t.assert.strictEqual(
      readFileSync(join(GAMES_DIR, "COMPONENTS.md"), "utf8"),
      componentReference(),
      "run npm run games -w @motli/core",
    );
    t.assert.strictEqual(
      readFileSync(join(GAMES_DIR, "game.schema.json"), "utf8"),
      schemaSource(),
      "run npm run games -w @motli/core",
    );
  });

  test("the JSON schema accepts every built-in game, and catches mistakes", (t: TestContext) => {
    const validate = new Ajv({ allErrors: true }).compile(gameSchema());
    for (const [file, text] of Object.entries(BUILTIN_GAME_FILES)) {
      t.assert.ok(
        validate(load(text)),
        `${file}: ${JSON.stringify(validate.errors, null, 2)}`,
      );
    }
    const gridWords = load(BUILTIN_GAME_FILES["gridwords.yaml"]) as {
      turn: { play: Record<string, Record<string, unknown>> };
    };
    const mistake = (change: (g: typeof gridWords) => void) => {
      const copy = structuredClone(gridWords);
      change(copy);
      return validate(copy);
    };
    t.assert.ok(!mistake((g) => (g.turn.play.make = {})));
    t.assert.ok(
      !mistake((g) => (g.turn.play.make = { place: null, trace: null })),
    );
    t.assert.ok(!mistake((g) => (g.turn.play.check = { "real-word": null })));
    t.assert.ok(!mistake((g) => (g.turn.play.check = { bag: null })));
    t.assert.ok(
      !mistake((g) => (g.turn.play.make = { place: { form: "hand" } })),
    );
    t.assert.ok(
      !mistake((g) => ((g as Record<string, unknown>).extends = "wordsnake")),
    );
    t.assert.ok(!mistake((g) => ((g as Record<string, unknown>).schema = 2)));
    t.assert.ok(!mistake((g) => delete (g as Record<string, unknown>).schema));
    // components under another name, and options' values
    t.assert.ok(
      !mistake((g) => (g.turn.play.check = { touching: { use: "connectd" } })),
    );
    t.assert.ok(
      mistake((g) => (g.turn.play.check = { touching: { use: "connected" } })),
    );
    t.assert.ok(
      mistake((g) => (g.turn.play.make = { place: { lines: "$lines" } })),
    );
  });

  test("every built-in game can be made, alone and with the most players", (t: TestContext) => {
    for (const def of builtinGames().list()) {
      const overrides: Record<string, Record<string, unknown>> | undefined =
        def.id === "mixwords"
          ? { "letter-puzzle": { given: "taceso" } }
          : def.id === "wordguess"
            ? { "secret-word": { answer: "teats" } }
            : undefined;
      for (const players of [undefined, def.players.max]) {
        const s = makeGame(def, data, { players, overrides });
        t.assert.strictEqual(s.game, def.id);
        t.assert.strictEqual(s.info?.name, def.name);
        t.assert.ok(s.info?.instructions.startsWith(def.description));
        t.assert.strictEqual(
          s.players?.length,
          def.players.max > 1 ? players : undefined,
        );
      }
    }
  });

  test("games are laid out by turn: what's played when, and what a play consists of", (t: TestContext) => {
    const gridWords = builtinGames().require("gridwords");
    t.assert.strictEqual(gridWords.turns.order, "rotate");
    t.assert.deepStrictEqual(Object.keys(gridWords.turn.play.make), ["place"]);
    t.assert.deepStrictEqual(Object.keys(gridWords.turn.play.check), [
      "connected",
      "real-words",
    ]);
    t.assert.deepStrictEqual(Object.keys(gridWords.turn.instead), [
      "swap",
      "pass",
    ]);
    const wordSnake = builtinGames().require("wordsnake");
    t.assert.strictEqual(wordSnake.turns.order, "together");
    // the same checks, in different games
    const mixWords = builtinGames().require("mixwords");
    for (const check of ["min-length", "real-words", "not-repeated"]) {
      t.assert.ok(check in wordSnake.turn.play.check);
      t.assert.ok(check in mixWords.turn.play.check);
    }
    // the derived instructions follow the same layout
    const s = makeGame(gridWords, data, { players: 2 });
    t.assert.match(
      s.info!.instructions,
      /Instead of playing, on your turn:\n {2}\/swap <letters> +exchange tiles with the bag\n {2}\/pass +skip your turn/,
    );
    t.assert.match(s.info!.instructions, /Any time:\n {2}\/shuffle/);
  });

  test("a game can be written and played without any code", (t: TestContext) => {
    const library = new GameLibrary(BUILTIN_GAME_FILES);
    const def = library.add(`
schema: 1
id: tiny-gridwords
name: Tiny GridWords
description: GridWords on a 5 by 5 board with racks of four.
players: { max: 2 }
table:
  board: { size: 5 }
  bag:
  rack: { size: 4 }
turns:
  order: rotate
turn:
  play:
    make:
      place:
    check:
      connected:
      real-words:
    score:
      letter-values:
    then:
      refill:
  instead:
    pass:
end:
  idle-turns:
`);
    let s = makeGame(def, data, { players: ["ann", "bob"] });
    t.assert.strictEqual(tileSet(s, "board").tiles.length, 25);
    t.assert.strictEqual(tileSet(s, "hand:0").tiles.length, 4);
    t.assert.ok(!s.info?.instructions.includes("/swap"));
    setHand(s, "hand:0", "cats");
    s = play(s, "cats 3a");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(rows(tileSet(s, "board"))[2], "cats.");
    // no bingo for using all four
    t.assert.deepStrictEqual(
      s.players?.map((p) => p.score.value),
      [4, 0],
    );
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.played",
      "message.turn",
    ]);
    t.assert.ok(!handledEvent(s, "swap"));
  });

  test("mistakes in a definition are explained", (t: TestContext) => {
    const library = new GameLibrary(BUILTIN_GAME_FILES);
    const tryAdd = (yaml: string) => () => library.add(yaml, "mine.yaml");
    const game = (play: string, rest = "") =>
      `schema: 1\nid: x\nname: X\ndescription: A game.\ntable: { dealt-grid: }\nturn:\n  play:\n${play}\n${rest}`;
    t.assert.throws(
      tryAdd(game("    make: { trace-word: }")),
      /x: turn\.play\.make\.trace-word: there's no component called trace-word/,
    );
    t.assert.throws(
      tryAdd(game("    make: { trace: { minimum: 3 } }")),
      /trace has no parameter "minimum" \(it takes on, diagonals, reuse\)/,
    );
    t.assert.throws(
      tryAdd(game("    make: { trace: }\n    check: { bag: }")),
      /turn\.play\.check\.bag: bag belongs under table/,
    );
    t.assert.throws(
      tryAdd(game("    make: { trace: { reuse: $reuse } }")),
      /uses \$reuse, which isn't one of the options/,
    );
    t.assert.throws(
      tryAdd(game("    make: { trace: { reuse: maybe } }")),
      /turn\.play\.make\.trace\.reuse should be true or false/,
    );
    // checks that only fit some ways of playing are caught as the game's made
    const wordSnakeWithBoard = library.add(
      game("    make: { trace: }\n    check: { connected: }"),
    );
    t.assert.throws(
      () => makeGame(wordSnakeWithBoard, data),
      /connected \(which goes with place\) needs a component that provides place/,
    );
    t.assert.throws(
      tryAdd(game("    check: { real-words: }")),
      /make should name the one component that makes a play/,
    );
    t.assert.throws(
      tryAdd(game("    make: { trace: }", "extends: wordsnake")),
      /unknown setting "extends"/,
    );
    t.assert.throws(
      tryAdd(game("    make: { trace: }", "turns: { order: sometimes }")),
      /turns\.order should be rotate \(taking turns\) or together/,
    );
    t.assert.throws(tryAdd("id: x\nname: [X"), /isn't valid YAML/);
    // the version of the file format
    const version = (v: string) =>
      tryAdd(game("    make: { trace: }").replace("schema: 1\n", v));
    t.assert.throws(version(""), /x: needs the version .*: schema: 1/);
    t.assert.throws(
      version("schema: 2\n"),
      /version 2 of the game file format, newer than this version of motli reads \(1\); update motli/,
    );
    t.assert.throws(
      version("schema: one\n"),
      /schema should be a version number/,
    );
  });

  test("settings are checked against the game's options", (t: TestContext) => {
    const wordSnake = builtinGames().require("wordsnake");
    t.assert.throws(
      () => makeGame(wordSnake, data, { options: { size: 20 } }),
      /size should be from 2 to 8/,
    );
    t.assert.throws(
      () => makeGame(wordSnake, data, { options: { colour: "red" } }),
      /has no setting "colour"/,
    );
    const s = makeGame(wordSnake, data, { options: { size: "5", time: 0 } });
    t.assert.strictEqual(tileSet(s, "board").tiles.length, 25);
    t.assert.strictEqual(s.endsAt, undefined);
    t.assert.ok(needsTiles(wordSnake));
    t.assert.ok(!needsTiles(builtinGames().require("wordguess")));
  });

  test("a default can depend on another option", (t: TestContext) => {
    const gridWords = builtinGames().require("gridwords");
    t.assert.deepStrictEqual(
      [
        optionValues(gridWords).size,
        optionValues(gridWords, { dimensions: 3 }).size,
        optionValues(gridWords, { dimensions: "4" }).size,
        optionValues(gridWords, { dimensions: 3, size: 7 }).size,
      ],
      [15, 5, 5, 7],
    );
    const board = (options: Record<string, unknown>) =>
      tileSet(makeGame(gridWords, data, { options }), "board").tiles.length;
    t.assert.strictEqual(board({}), 225);
    t.assert.strictEqual(board({ dimensions: 3 }), 125);
    t.assert.strictEqual(board({ dimensions: 3, size: 3 }), 27);
    const wordRush = builtinGames().require("wordrush");
    t.assert.deepStrictEqual(
      [2, 3, 4].map((d) => optionValues(wordRush, { dimensions: d }).size),
      [26, 15, 9],
    );
    // choices match by value
    t.assert.strictEqual(
      optionValues(gridWords, { layout: "diamond" }).size,
      11,
    );
    t.assert.strictEqual(
      optionValues(gridWords, { layout: "alternate" }).size,
      15,
    );

    const mistake = (replace: string) => () =>
      new GameLibrary().add(
        BUILTIN_GAME_FILES["gridwords.yaml"].replace(
          "      dimensions: { 3+: 5 }",
          replace,
        ),
      );
    t.assert.throws(
      mistake("      depth: { 3+: 5 }"),
      /options\.size\.default-for: depth isn't another of the options/,
    );
    t.assert.throws(
      mistake("      dimensions: { lots: 5 }"),
      /dimensions: lots should be a number or a range \(e\.g\. 3-5, or 3\+\)/,
    );
    t.assert.throws(
      mistake("      dimensions: { 3+: big }"),
      /default-for\.dimensions\.3\+ should be a number, like size's default/,
    );
  });
});

suite("diagonal gridwords", () => {
  const def = builtinGames().require("gridwords");
  const diagonals = { options: { diagonals: true } };

  test("words run diagonally, written with \\ (down) or / (up)", (t: TestContext) => {
    let s = makeGame(def, data, diagonals);
    setHand(s, "hand", "catsxyz");
    s = play(s, "cat 6f\\");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    const board = rows(tileSet(s, "board"));
    t.assert.strictEqual(board[5][5], "c");
    t.assert.strictEqual(board[6][6], "a");
    t.assert.strictEqual(board[7][7], "t");
    // up and to the right from the t
    setHand(s, "hand", "seaxyzq");
    s = play(s, "tea 8h/");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    const after = rows(tileSet(s, "board"));
    t.assert.strictEqual(after[6][8], "e");
    t.assert.strictEqual(after[5][9], "a");
  });

  test("tiles touching diagonally connect, and must make words along the diagonal", (t: TestContext) => {
    const start = (diagonal: boolean) => {
      const s = play(
        makeGame(def, data, { options: { diagonals: diagonal } }),
        "/shuffle",
      );
      setHand(s, "hand", "catsxyz");
      const after = play(s, "cat 8g");
      setHand(after, "hand", "atxxxxx");
      return after;
    };
    // "at" down from 9j touches the t of "cat" only diagonally, making "ta" along it
    t.assert.deepStrictEqual(invalidKeys(play(start(true), "at j9")), []);
    t.assert.deepStrictEqual(invalidKeys(play(start(false), "at j9")), [
      "invalid.notConnected",
    ]);
    // "tx" along the diagonal isn't a word
    const s = start(true);
    setHand(s, "hand", "xa");
    t.assert.deepStrictEqual(invalidKeys(play(s, "ax j9")), [
      "invalid.notWords",
    ]);
  });

  test("without a position, diagonal places are offered too", (t: TestContext) => {
    let s = makeGame(def, data, diagonals);
    setHand(s, "hand", "catsxyz");
    s = play(s, "cat");
    t.assert.ok(
      (s.choices ?? []).some(
        (c) => c.input.endsWith("\\") || c.input.endsWith("/"),
      ),
    );
  });
});

suite("wordsnake variants", () => {
  test("tiles can be reused, but not twice in a row", (t: TestContext) => {
    const board = grid("toxxxxxxxxxxxxxx", 4);
    const make = (reuse: boolean) => {
      const s = makeGame(builtinGames().require("wordsnake"), data, {
        options: { time: 0, reuse },
      });
      s.tileSets[0].tiles = board.tiles.map((x) => x.clone());
      return s;
    };
    t.assert.deepStrictEqual(invalidKeys(play(make(false), "toto")), [
      "invalid.notOnBoard",
    ]);
    const s = play(make(true), "toto");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(s.score.value, 1);
    // "toot" needs the same o twice in a row
    t.assert.deepStrictEqual(invalidKeys(play(s, "toot")), [
      "invalid.notOnBoard",
    ]);
    t.assert.deepStrictEqual(s.info?.ui.trace, {
      diagonals: true,
      reuse: true,
    });
    t.assert.strictEqual(s.info?.ui.singleUse, false);
    // reusing tiles, words are 4 letters or more, unless chosen otherwise
    const wordSnake = builtinGames().require("wordsnake");
    t.assert.strictEqual(optionValues(wordSnake)["min-length"], 3);
    t.assert.strictEqual(
      optionValues(wordSnake, { reuse: true })["min-length"],
      4,
    );
    t.assert.deepStrictEqual(invalidKeys(play(make(true), "tot")), [
      "invalid.tooShort",
    ]);
  });
});

suite("drawn boards", () => {
  test("bonus squares come from the picture, mirrored, with custom bonuses", (t: TestContext) => {
    const s = makeGame(builtinGames().require("gridwords"), data, {
      options: { layout: "diamond" },
    });
    const board = tileSet(s, "board");
    t.assert.strictEqual(board.tiles.length, 121);
    const kind = (row: number, col: number) => board.at(row, col)?.colors[0];
    // Q in every corner
    for (const [r, c] of [
      [0, 0],
      [0, 10],
      [10, 0],
      [10, 10],
    ]) {
      t.assert.strictEqual(kind(r, c), 4);
    }
    // the center is a double word square
    t.assert.strictEqual(kind(5, 5), 3);
    t.assert.deepStrictEqual(s.info?.ui.bonusLabels, {
      1: "DL",
      2: "TL",
      3: "DW",
      4: "QW",
    });
    // across the center: c and t on double letters, a on the double word
    setHand(s, "hand", "catsxyz");
    const after = play(s, "cat 6e");
    t.assert.deepStrictEqual(invalidKeys(after), []);
    t.assert.strictEqual(after.score.value, (2 + 1 + 2) * 2);
  });

  test("the diamond board is 11 by 11, its size by default", (t: TestContext) => {
    const gridWords = builtinGames().require("gridwords");
    t.assert.strictEqual(
      optionValues(gridWords, { layout: "diamond" }).size,
      11,
    );
    t.assert.throws(
      () =>
        makeGame(gridWords, data, { options: { layout: "diamond", size: 15 } }),
      /diamond layout is for 11 by 11 boards/,
    );
    t.assert.throws(
      () =>
        makeGame(gridWords, data, {
          options: { diagonals: true, dimensions: 3 },
        }),
      /only run diagonally on 2d boards/,
    );
  });
});

suite("games online", () => {
  test("the host sends the whole definition, so anyone can join a game they don't have", (t: TestContext) => {
    const wordSnake = builtinGames().require("wordsnake");
    const def = {
      ...wordSnake,
      id: "speed-wordsnake",
      name: "Speed WordSnake",
      description: "WordSnake in one minute.",
      options: {
        dimensions: wordSnake.options.dimensions,
        size: wordSnake.options.size,
        reuse: wordSnake.options.reuse,
        "min-length": wordSnake.options["min-length"],
      },
      end: { "time-limit": { seconds: 60 } },
    };
    const sent = JSON.parse(
      JSON.stringify({
        game: def.id,
        definition: def,
        options: { size: 5 },
        dictionary: "dict.json",
        tiles: "tiles.json",
      }),
    );
    const config = parseGameConfig(sent);
    t.assert.strictEqual(config.definition.name, "Speed WordSnake");
    const s = gameMaker(config, data)(["ann", "bob"]);
    t.assert.strictEqual(tileSet(s, "board").tiles.length, 25);
    t.assert.ok(s.simultaneous);
    t.assert.throws(
      () =>
        parseGameConfig({
          ...sent,
          definition: { ...sent.definition, anytime: { "run-code": {} } },
        }),
      /there's no component called run-code/,
    );
    // a host with a newer motli may send a game in a newer format
    t.assert.throws(
      () =>
        parseGameConfig({
          ...sent,
          definition: { ...sent.definition, schema: 2 },
        }),
      /newer than this version of motli reads/,
    );
    t.assert.throws(
      () => parseGameConfig({ ...sent, options: { size: 99 } }),
      /size should be from 2 to 8/,
    );
    t.assert.throws(
      () =>
        parseGameConfig({
          ...sent,
          game: "wordguess",
          definition: builtinGames().require("wordguess"),
        }),
      /can't be played online/,
    );
  });
});
