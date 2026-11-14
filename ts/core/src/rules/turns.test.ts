import test, { suite, TestContext } from "node:test";
import { makePlayers } from "./turns";

suite("makePlayers", () => {
  test("from names", (t: TestContext) => {
    t.assert.deepStrictEqual(
      makePlayers(["ann", "bob"])?.map((p) => p.name),
      ["ann", "bob"],
    );
  });

  test("from a count", (t: TestContext) => {
    t.assert.deepStrictEqual(
      makePlayers(3)?.map((p) => p.name),
      ["player 1", "player 2", "player 3"],
    );
  });

  test("fewer than 2 players is a solo game", (t: TestContext) => {
    t.assert.strictEqual(makePlayers(1), undefined);
    t.assert.strictEqual(makePlayers(0), undefined);
    t.assert.strictEqual(makePlayers(["ann"]), undefined);
    t.assert.strictEqual(makePlayers(), undefined);
  });

  test("rejects invalid counts", (t: TestContext) => {
    t.assert.throws(() => makePlayers(-1));
    t.assert.throws(() => makePlayers(2.5));
  });
});
