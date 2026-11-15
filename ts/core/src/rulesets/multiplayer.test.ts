import test, { suite, TestContext } from "node:test";
import { Tile } from "../TileSet";
import { State } from "../types";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  setHand,
  tileSet,
} from "../testUtils";
import { scoreOf } from "../rules/turns";
import { gridWords } from "./rulesets";
import { anagrams } from "./rulesets";

const scores = (s: State) => s.players?.map((p) => p.score.value);

suite("multiplayer gridwords", () => {
  const dict = dictionary("cat", "it", "at");
  const letterScores = { c: 3, x: 8, z: 10 };

  function newGame(bagLetters = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeee") {
    const s = gridWords(dict, bag(bagLetters), { players: ["ann", "bob"] });
    setHand(s, "hand:0", "catsixz", letterScores);
    setHand(s, "hand:1", "itsdogx", letterScores);
    return s;
  }

  test("deals each player a private rack", (t: TestContext) => {
    const s = gridWords(dict, bag("abcdefghijklmnopqrstuvwxyzabcd"), {
      players: ["ann", "bob", "cy"],
    });
    t.assert.strictEqual(s.turn, 0);
    for (const i of [0, 1, 2]) {
      const hand = tileSet(s, `hand:${i}`);
      t.assert.strictEqual(hand.filledCount, 7);
      t.assert.strictEqual(hand.owner, i);
      t.assert.ok(hand.display?.private);
    }
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 30 - 21);
  });

  test("players take turns, each scoring and drawing for themselves", (t: TestContext) => {
    let s = play(newGame(), "cat 8g");
    t.assert.deepStrictEqual(scores(s), [10, 0]);
    t.assert.strictEqual(s.turn, 1);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.played",
      "message.turn",
    ]);
    t.assert.strictEqual(tileSet(s, "hand:0").filledCount, 7);
    t.assert.strictEqual(tileSet(s, "hand:1").word(), "itsdogx");

    // an invalid play doesn't use up bob's turn, and uses bob's rack
    t.assert.deepStrictEqual(invalidKeys(play(s, "caz 8g")), [
      "invalid.conflictingTile",
    ]);
    t.assert.deepStrictEqual(invalidKeys(play(s, "zt i7")), [
      "invalid.notInHand",
    ]);
    s = play(s, "it i7");
    t.assert.deepStrictEqual(scores(s), [10, 3]);
    t.assert.strictEqual(s.turn, 0);
  });

  test("swapping and passing end the turn; enough scoreless turns end the game", (t: TestContext) => {
    let s = play(newGame(), "/pass");
    t.assert.strictEqual(s.turn, 1);
    s = play(s, "/swap x", "/pass");
    t.assert.strictEqual(s.turn, 1);
    t.assert.ok(!s.over);
    s = play(s, "/pass");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.passed",
      "message.allPassed",
      "message.standings",
    ]);
    // everyone loses what's on their rack
    t.assert.ok(scoreOf(s, 0).value < 0 && scoreOf(s, 1).value < 0);
  });

  test("going out takes the value of everyone else's racks", (t: TestContext) => {
    let s = newGame("");
    setHand(s, "hand:0", "cat", letterScores);
    setHand(s, "hand:1", "xz", letterScores);
    s = play(s, "cat 8g");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(scores(s), [10 + 18, -18]);
    const standings = s.messages?.find(
      (m) => typeof m !== "string" && m.key === "message.standings",
    );
    t.assert.strictEqual(
      typeof standings !== "string" && standings?.opts?.winner,
      "ann",
    );
  });

  test("accepts a number of players", (t: TestContext) => {
    const s = gridWords(dict, bag("abcdefghijklmnopqrstuvwxyz"), {
      players: 3,
    });
    t.assert.deepStrictEqual(
      s.players?.map((p) => p.name),
      ["player 1", "player 2", "player 3"],
    );
    t.assert.strictEqual(tileSet(s, "hand:2").filledCount, 7);
    t.assert.strictEqual(tileSet(s, "bag").filledCount, 26 - 21);
  });

  test("solo games can't pass", (t: TestContext) => {
    const s = gridWords(dict, bag("abcdefgh"));
    t.assert.deepStrictEqual(invalidKeys(play(s, "/pass")), [
      "invalid.soloPass",
    ]);
  });
});

suite("multiplayer anagrams", () => {
  const dict = dictionary("rate", "stare", "tear");

  function newGame(poolLetters: string, bagLetters: string) {
    const s = anagrams(dict, bag("z"), { players: ["ann", "bob"] });
    tileSet(s, "pool").tiles = poolLetters.split("").map((l) => new Tile([l]));
    tileSet(s, "bag").tiles = bagLetters.split("").map((l) => new Tile([l]));
    return s;
  }

  test("flips a tile at the start of each turn", (t: TestContext) => {
    let s = anagrams(dict, bag("abcde"), { players: ["ann", "bob"] });
    t.assert.strictEqual(tileSet(s, "pool").filledCount, 1);
    t.assert.deepStrictEqual(invalidKeys(play(s, "/flip")), [
      "invalid.autoFlip",
    ]);
    s = play(s, "");
    t.assert.strictEqual(s.turn, 1);
    t.assert.strictEqual(tileSet(s, "pool").filledCount, 2);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.passed",
      "message.turn",
    ]);
  });

  test("players claim words and steal each other's", (t: TestContext) => {
    let s = newGame("rate", "s");
    s = play(s, "rate");
    t.assert.deepStrictEqual(scores(s), [4, 0]);
    t.assert.strictEqual(s.turn, 1);
    // the s was flipped for bob
    t.assert.strictEqual(tileSet(s, "pool").word(), "s");

    s = play(s, "stare");
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.stole",
      "message.turn",
    ]);
    t.assert.deepStrictEqual(scores(s), [0, 5]);
    const word = s.tileSets.find((w) => w.name.startsWith("word:"));
    t.assert.strictEqual(word?.owner, 1);
    t.assert.strictEqual(s.turn, 0);
  });

  test("ends once the bag is empty and everyone passes", (t: TestContext) => {
    let s = newGame("rate", "");
    s = play(s, "rate", "/pass");
    t.assert.ok(!s.over);
    s = play(s, "");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(scores(s), [4, 0]);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.passed",
      "message.allPassed",
      "message.standings",
    ]);
  });
});
