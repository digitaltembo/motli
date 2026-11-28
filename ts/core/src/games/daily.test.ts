import test, { suite, TestContext } from "node:test";
import { builtinGames, makeGame } from ".";
import { State } from "../types";
import { dictionary } from "../testUtils";
import { dailySeed, dayOf, makeDaily } from "./daily";

const words = dictionary(
  ..."crane slate tests eerie speed abbey plumb ghost fjord nymph quilt vexed waltz brisk caddy".split(
    " ",
  ),
);

/** What a game dealt: every tile set's letters */
const dealt = (s: State) =>
  JSON.stringify(s.tileSets.map((t) => t.tiles.map((tile) => tile?.values)));

const wordguess = builtinGames().require("wordguess");
const daily = (options: Record<string, unknown>, day: string) =>
  makeDaily(
    wordguess,
    options,
    () => makeGame(wordguess, { dictionary: words }, { options }),
    day,
  );

suite("daily puzzles", () => {
  test("are had by the games marked daily", (t: TestContext) => {
    const ids = builtinGames()
      .list()
      .filter((g) => g.daily)
      .map((g) => g.id)
      .sort();
    t.assert.deepStrictEqual(ids, [
      "mixwords",
      "wordguess",
      "wordsearch",
      "wordsnake",
    ]);
  });

  test("days are local dates", (t: TestContext) => {
    t.assert.strictEqual(dayOf(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
  });

  test("are the same for the same game, settings and day", (t: TestContext) => {
    const a = daily({ words: 2 }, "2026-11-15");
    const b = daily({ words: 2 }, "2026-11-15");
    t.assert.strictEqual(dealt(a), dealt(b));
    t.assert.strictEqual(a.daily, "2026-11-15");
  });

  test("settings given or left as defaults are the same", (t: TestContext) => {
    t.assert.strictEqual(
      dailySeed(wordguess, {}, "2026-11-15"),
      dailySeed(wordguess, { words: 1, length: "5" }, "2026-11-15"),
    );
  });

  test("differ by day and by settings", (t: TestContext) => {
    const day = "2026-11-15";
    const seeds = [
      dailySeed(wordguess, { words: 1 }, day),
      dailySeed(wordguess, { words: 2 }, day),
      dailySeed(wordguess, { words: 1 }, "2026-11-16"),
      dailySeed(builtinGames().require("wordsearch"), {}, day),
    ];
    t.assert.strictEqual(new Set(seeds).size, seeds.length);
    // with 15 words to pick from, some day in a week picks a different one
    const week = Array.from({ length: 7 }, (_, i) =>
      dealt(daily({}, `2026-11-${10 + i}`)),
    );
    t.assert.ok(new Set(week).size > 1);
  });

  test("aren't made for games without one", (t: TestContext) => {
    const gridwords = builtinGames().require("gridwords");
    t.assert.throws(() => makeDaily(gridwords, {}, () => ({}) as State));
  });
});
