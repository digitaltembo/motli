import test, { suite, TestContext } from "node:test";
import { Tile } from "../TileSet";
import { wordRush } from "../rulesets/rulesets";
import { wordSnake } from "../rulesets/rulesets";
import { gridWords } from "../rulesets/rulesets";
import {
  bag,
  dictionary,
  invalidKeys,
  labelKeys,
  setHand,
  tileSet,
} from "../testUtils";
import { State } from "../types";
import { channelPair } from "./channel";
import { ClientMessage, ServerMessage } from "./protocol";
import { Relay } from "./relay";
import { CreateGame, NetSession } from "./session";

const flush = () => new Promise((resolve) => setImmediate(resolve));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts a networked game with a session per player */
async function startGame(create: CreateGame, names = ["ann", "bob"]) {
  const relay = new Relay({ players: names.length, config: null, seed: 3 });
  const sessions = names.map((name) => {
    const [client, server] = channelPair<ClientMessage, ServerMessage>();
    relay.connect(server);
    return new NetSession(client, () => create, name);
  });
  await flush();
  return sessions;
}

const scores = (s?: State) => s?.players?.map((p) => p.score.value);

suite("networked wordsnake", () => {
  const dict = dictionary("cat", "act", "tact", "cats", "scat");
  const game =
    (timeLimit = 0): CreateGame =>
    (players) => {
      const s = wordSnake(dict, bag("abcdefghijklmnop"), {
        players,
        timeLimit,
      });
      // c a t x
      // s t q x
      // x x i x
      // x x x x
      tileSet(s, "board").tiles = "catxstqxxxixxxxx"
        .split("")
        .map((l) => new Tile([l === "q" ? "qu" : l]));
      return s;
    };

  test("everyone plays at once, keeping their own words", async (t: TestContext) => {
    const [ann, bob] = await startGame(game());
    t.assert.ok(ann.isMyTurn && bob.isMyTurn);
    ann.handleInput("cat");
    bob.handleInput("cat");
    bob.handleInput("act");
    await flush();
    t.assert.deepStrictEqual(scores(ann.state), [1, 2]);
    t.assert.deepStrictEqual(scores(bob.state), [1, 2]);
    // finding words is private: nothing is announced
    t.assert.deepStrictEqual(ann.state?.announcements ?? [], []);

    // each player can find a word once, but other players finding it doesn't stop them
    ann.handleInput("cat");
    await flush();
    t.assert.deepStrictEqual(invalidKeys(ann.state!), [
      "invalid.playAreaHasDuplicateWord",
    ]);
    ann.handleInput("/words");
    await flush();
    t.assert.ok(JSON.stringify(ann.state?.messages).includes('"words":"cat"'));
  });

  test("words found by more than one player don't score", async (t: TestContext) => {
    const [ann, bob] = await startGame(game());
    ann.handleInput("cat");
    ann.handleInput("tact");
    bob.handleInput("cat");
    bob.handleInput("act");
    await flush();
    bob.handleInput("/end");
    await flush();
    for (const s of [ann.state, bob.state]) {
      t.assert.ok(s?.over);
      t.assert.deepStrictEqual(scores(s), [1, 1]);
      t.assert.deepStrictEqual(labelKeys(s?.announcements), [
        "message.wordSnakeSummary",
        "message.wordSnakeSummary",
        "message.wordSnakeShared",
        "message.standingsTie",
      ]);
    }
  });

  test("ends everywhere when time runs out", async (t: TestContext) => {
    const [ann, bob] = await startGame(game(0.2));
    ann.handleInput("cat");
    await flush();
    t.assert.ok(!ann.state?.over);
    await sleep(500);
    for (const s of [ann.state, bob.state]) {
      t.assert.ok(s?.over);
      t.assert.ok(labelKeys(s?.announcements).includes("message.timeUp"));
    }
    t.assert.deepStrictEqual(scores(bob.state), [1, 0]);
  });
});

suite("networked wordrush", () => {
  const dict = dictionary("cat", "dog", "cats", "dogs", "at");
  const game =
    (pool = "ssssssssss"): CreateGame =>
    (players) => {
      const s = wordRush(dict, bag(pool), { players, handSize: 3 });
      setHand(s, "hand:0", "cat");
      setHand(s, "hand:1", "dog");
      return s;
    };

  test("each player builds their own grid at the same time", async (t: TestContext) => {
    const [ann, bob] = await startGame(game());
    ann.handleInput("cat");
    bob.handleInput("dog");
    await flush();
    for (const s of [ann.state!, bob.state!]) {
      t.assert.strictEqual(tileSet(s, "grid:0").word(), "cat");
      t.assert.strictEqual(tileSet(s, "grid:1").word(), "dog");
      t.assert.strictEqual(tileSet(s, "hand:0").filledCount, 0);
    }
  });

  test("a draw makes everyone draw", async (t: TestContext) => {
    const [ann, bob] = await startGame(game());
    ann.handleInput("cat");
    await flush();
    // bob still has tiles, so can't draw
    bob.handleInput("/draw");
    await flush();
    t.assert.deepStrictEqual(invalidKeys(bob.state!), [
      "invalid.tilesRemaining",
    ]);
    ann.handleInput("/draw");
    await flush();
    for (const s of [ann.state!, bob.state!]) {
      t.assert.strictEqual(tileSet(s, "hand:0").filledCount, 1);
      t.assert.strictEqual(tileSet(s, "hand:1").filledCount, 4);
      // 10, less 3 for each starting hand, less 1 each for the draw
      t.assert.strictEqual(tileSet(s, "bag").filledCount, 2);
      t.assert.deepStrictEqual(labelKeys(s.announcements), [
        "message.drawCalled",
      ]);
    }
    // ann's new s makes "cats"
    ann.handleInput("cats");
    await flush();
    t.assert.strictEqual(tileSet(bob.state!, "grid:0").word(), "cats");
  });

  test("drawing when the pool can't go round wins", async (t: TestContext) => {
    const [ann, bob] = await startGame(game("sssssss"));
    ann.handleInput("cat");
    // plays are checked against the game as of the last play that came back
    await flush();
    ann.handleInput("/draw");
    await flush();
    for (const s of [ann.state!, bob.state!]) {
      t.assert.ok(s.over);
      t.assert.deepStrictEqual(labelKeys(s.announcements), [
        "message.usedAllWinner",
      ]);
    }
    bob.handleInput("dog");
    await flush();
    t.assert.deepStrictEqual(invalidKeys(bob.state!), ["invalid.gameOver"]);
  });
});

suite("checking plays before sending them", () => {
  test("doesn't count the check against the game (e.g. passes)", async (t: TestContext) => {
    const [ann, bob] = await startGame((players) =>
      gridWords(dictionary("cat"), bag("abcdefghijklmnopqrstuvwxyz"), {
        players,
      }),
    );
    // two players end after 4 scoreless turns in a row
    for (const session of [ann, bob, ann]) {
      session.handleInput("/pass");
      await flush();
    }
    t.assert.ok(!ann.state?.over);
    bob.handleInput("/pass");
    await flush();
    t.assert.ok(ann.state?.over && bob.state?.over);
  });
});
