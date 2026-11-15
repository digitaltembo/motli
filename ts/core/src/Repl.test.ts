import test, { suite, TestContext } from "node:test";
import { Repl } from "./Repl";
import { gridWords } from "./rulesets/rulesets";
import { bag, dictionary, invalidKeys } from "./testUtils";
import { State } from "./types";

suite("Repl", () => {
  const newGame = () =>
    gridWords(dictionary("cat"), bag("abcdefghijklmnopqrstuvwxyz"), {
      players: ["ann", "bob"],
    });

  test("/replay starts the game afresh, once it's over", (t: TestContext) => {
    const r = new Repl(newGame(), newGame);
    const replays: State[] = [];
    r.addTypedListener("replay", (s) => replays.push(s));

    r.handleInput("/replay");
    t.assert.deepStrictEqual(invalidKeys(r.state), ["invalid.notOver"]);
    t.assert.deepStrictEqual(replays, []);

    r.handleInput("/end");
    t.assert.ok(r.state.over);
    r.handleInput("/replay");
    t.assert.ok(!r.state.over);
    t.assert.deepStrictEqual(replays, [r.state]);
    t.assert.deepStrictEqual(
      r.state.players?.map((p) => p.name),
      ["ann", "bob"],
    );
  });

  test("leaves /replay to the surface without a way to restart", (t: TestContext) => {
    const r = new Repl(newGame());
    const unhandled: string[] = [];
    r.addTypedListener("unhandledCommand", ([cmd]) => unhandled.push(cmd));
    r.handleInput("/replay");
    t.assert.deepStrictEqual(unhandled, ["replay"]);
  });
});
