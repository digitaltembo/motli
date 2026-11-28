import test, { suite, TestContext } from "node:test";
import { builtinGames, makeGame } from ".";
import { State } from "../types";
import { bag, dictionary, play as enter } from "../testUtils";
import {
  canShare,
  checkPuzzles,
  currentPuzzle,
  decodeSharedGame,
  encodeSharedGame,
  makeShared,
  SharedGame,
  shareGame,
  splitPuzzles,
  startOfDay,
} from "./shared";
import { lettersIn } from "./types";

const words = dictionary(
  ..."crane slate tests eerie speed abbey plumb ghost fjord nymph quilt vexed waltz brisk caddy tower".split(
    " ",
  ),
);
const data = { dictionary: words, tiles: bag("abcdefghijklmnopqrstuvwxyz") };
const dealt = (s: State) =>
  JSON.stringify(s.tileSets.map((t) => t.tiles.map((tile) => tile?.values)));
/** The letters of a tile set, e.g. a secret word */
const letters = (s: State, name: string) =>
  s.tileSets
    .find((t) => t.name === name)!
    .tiles.map((t) => t.values[0])
    .join("");

const game = (id: string) => builtinGames().require(id);
const wordguess = game("wordguess");
const from = startOfDay("2026-11-15");
const at = (day: string, hour = 12) =>
  new Date(startOfDay(day).getTime() + hour * 3600e3);

const play = (shared: SharedGame, now: Date) =>
  makeShared(
    shared,
    (overrides) =>
      makeGame(shared.definition, data, {
        options: shared.options,
        overrides,
      }),
    now,
  );

suite("shared puzzles", () => {
  test("are played one after another, each for its time", (t: TestContext) => {
    const shared = shareGame(wordguess, {}, ["crane", "ghost", "plumb"], {
      from,
    });
    t.assert.strictEqual(
      letters(play(shared, at("2026-11-15")), "answer"),
      "crane",
    );
    t.assert.strictEqual(
      letters(play(shared, at("2026-11-16", 0)), "answer"),
      "ghost",
    );
    const last = play(shared, at("2026-11-17", 23));
    t.assert.strictEqual(letters(last, "answer"), "plumb");
    t.assert.deepStrictEqual(last.shared, {
      number: 3,
      of: 3,
      from: startOfDay("2026-11-17").toISOString(),
      until: startOfDay("2026-11-18").toISOString(),
    });
  });

  test("can't be played before the first or after the last", (t: TestContext) => {
    const shared = shareGame(wordguess, {}, ["crane", "ghost"], { from });
    t.assert.throws(
      () => play(shared, at("2026-11-14")),
      /can't be played until/,
    );
    t.assert.throws(
      () => play(shared, at("2026-11-17")),
      /could only be played until/,
    );
  });

  test("last as long as chosen", (t: TestContext) => {
    const shared = shareGame(wordguess, {}, ["crane", "ghost"], {
      from,
      every: "1w",
    });
    const current = currentPuzzle(shared, at("2026-11-21"));
    t.assert.ok(current.status === "open" && current.index === 0);
    const hourly = shareGame(wordguess, {}, ["crane", "ghost"], {
      from,
      every: "1h",
    });
    t.assert.strictEqual(
      letters(play(hourly, new Date(from.getTime() + 90 * 60e3)), "answer"),
      "ghost",
    );
  });

  test("change at midnight even when the clocks change", (t: TestContext) => {
    // clocks change in early November or late October in many places; days are on the calendar
    const shared = shareGame(
      wordguess,
      {},
      Array.from({ length: 30 }, () => "crane"),
      { from: startOfDay("2026-10-15") },
    );
    const current = currentPuzzle(shared, startOfDay("2026-11-10"));
    t.assert.ok(current.status === "open");
    t.assert.strictEqual(current.index, 26);
    t.assert.strictEqual(
      current.from.getTime(),
      startOfDay("2026-11-10").getTime(),
    );
  });

  test("are the same for everyone, after going through a file", (t: TestContext) => {
    const shared = shareGame(wordguess, { words: 3 }, ["ghost tower crane"], {
      from,
    });
    const text = encodeSharedGame(shared);
    t.assert.ok(!/ghost|tower|wordguess/.test(text));
    const read = decodeSharedGame(text);
    t.assert.deepStrictEqual(read, shared);
    t.assert.strictEqual(
      dealt(play(read, at("2026-11-15"))),
      dealt(play(shared, at("2026-11-15"))),
    );
  });

  test("set a word search's words and its whole grid", (t: TestContext) => {
    const wordsearch = game("wordsearch");
    const written = `
      # rows of 6 letters, with one too many at the end
      ghost tower crane
      ghostq
      towerq
      qqqqqq
      craneq
      qqqqqq
      qqqqqq
      c
    `;
    const puzzles = splitPuzzles(wordsearch, { size: 6 }, written);
    t.assert.strictEqual(puzzles.length, 1);
    t.assert.deepStrictEqual(
      checkPuzzles(wordsearch, { size: 6 }, puzzles, data),
      [
        "Puzzle 1 (ghost tower crane): the grid should be 6 rows of 6 letters (36 in all), not 37 letters",
      ],
    );
    const fixed = puzzles[0].replace(/\nc$/, "");
    t.assert.deepStrictEqual(
      checkPuzzles(wordsearch, { size: 6 }, [fixed], data),
      [],
    );
    const s = play(
      shareGame(wordsearch, { size: 6 }, [fixed], { from }),
      at("2026-11-15"),
    );
    t.assert.strictEqual(
      letters(s, "grid"),
      lettersIn(fixed.split("\n").slice(1).join("")),
    );
    t.assert.strictEqual(letters(s, "list"), "craneghosttower");
    // marking a word finds it where it is
    const found = enter(s, "4a 4e");
    t.assert.strictEqual(found.score.value, 1);
  });

  test("check a word search's words are each in its grid once", (t: TestContext) => {
    const wordsearch = game("wordsearch");
    const grid = "ghostq towerq qqqqqq qqqqqq ghostq qqqqqq"
      .split(" ")
      .join("\n");
    t.assert.deepStrictEqual(
      checkPuzzles(
        wordsearch,
        { size: 6 },
        [`ghost tower crane\n${grid}`],
        data,
      ),
      [
        "Puzzle 1 (ghost tower crane): crane isn't in the grid (across, down, diagonally or backwards)",
      ],
    );
    t.assert.deepStrictEqual(
      checkPuzzles(wordsearch, { size: 6 }, [`ghost tower\n${grid}`], data),
      ["Puzzle 1 (ghost tower): ghost is in the grid more than once"],
    );
  });

  test("are written one to a line, unless they take several", (t: TestContext) => {
    t.assert.deepStrictEqual(
      splitPuzzles(wordguess, {}, "crane\n\n# a comment\n ghost \n"),
      ["crane", "ghost"],
    );
    t.assert.deepStrictEqual(
      splitPuzzles(game("wordsearch"), {}, "a b\nxy\nzw\n\n\nc d\nqq\n"),
      ["a b\nxy\nzw", "c d\nqq"],
    );
  });

  test("set what each game would otherwise pick", (t: TestContext) => {
    const two = shareGame(wordguess, { words: 2 }, ["crane, ghost"], { from });
    const s = play(two, at("2026-11-15"));
    t.assert.deepStrictEqual(
      [letters(s, "answer-1"), letters(s, "answer-2")],
      ["crane", "ghost"],
    );
    const snake = shareGame(game("wordsnake"), { size: 2 }, ["ab cd"], {
      from,
    });
    t.assert.strictEqual(
      letters(play(snake, at("2026-11-15")), "board"),
      "abcd",
    );
  });

  test("are checked before they're shared", (t: TestContext) => {
    t.assert.deepStrictEqual(
      checkPuzzles(
        wordguess,
        {},
        ["crane", "cranes", "zzzzz", "crane ghost"],
        data,
      ),
      [
        "Puzzle 2 (cranes): cranes should have 5 letters",
        "Puzzle 3 (zzzzz): zzzzz isn't a word in the dictionary",
        "Puzzle 4 (crane ghost): should be 1 word, not 2",
      ],
    );
    t.assert.deepStrictEqual(
      checkPuzzles(game("mixwords"), {}, ["abcdefg", "aabcdef", "abc"], data),
      [
        "Puzzle 2 (aabcdef): aabcdef should have no letter twice",
        "Puzzle 3 (abc): abc should be 7 letters (the required one first), not 3",
      ],
    );
    t.assert.deepStrictEqual(
      checkPuzzles(game("wordsnake"), {}, ["abcd"], data),
      ["Puzzle 1 (abcd): should be 16 letters, one per tile, not 4"],
    );
  });

  test("need a game with something to set, played alone", (t: TestContext) => {
    t.assert.ok(canShare(wordguess));
    t.assert.ok(!canShare(game("gridwords")));
    t.assert.throws(() => shareGame(game("gridwords"), {}, ["crane"]));
    t.assert.throws(() => shareGame(wordguess, {}, ["  "]), /no puzzles/);
    t.assert.throws(() =>
      shareGame(wordguess, {}, ["crane"], { every: "1 day" }),
    );
  });

  test("reject files that aren't shared puzzles", (t: TestContext) => {
    t.assert.throws(() => decodeSharedGame("schema: 1"), /isn't a motli/);
    t.assert.throws(
      () => decodeSharedGame("motli shared puzzles v1\nnotbase64!!"),
      /damaged/,
    );
  });
});
