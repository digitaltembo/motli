import test, { suite, TestContext } from "node:test";
import { bag, dictionary } from "../testUtils";
import { wordSnake, gridWords } from "../rulesets/rulesets";
import { Tile } from "../TileSet";
import { State } from "../types";
import { channelPair } from "../net/channel";
import { ClientMessage, ServerMessage } from "../net/protocol";
import { Relay } from "../net/relay";
import { GameFactory, NetSession } from "../net/session";
import {
  ComputerPeer,
  DIFFICULTIES,
  DIFFICULTY_NAMES,
  Difficulty,
} from "./peer";

const dict = dictionary("cat", "cats", "scat", "at", "it", "sit", "tic", "act");
/** Plays at once, so tests don't wait */
const QUICK: Difficulty = { strength: 1, think: 0, pace: 0.01 };

const until = async (done: () => boolean, ms = 2000) => {
  const start = Date.now();
  while (!done()) {
    if (Date.now() - start > ms) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

/** A relay with a person seated, and computers */
function host(make: (players: string[]) => State, computers: number) {
  const factory: GameFactory = () => make;
  const relay = new Relay({ players: 1 + computers, config: {}, seed: 1 });
  const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
  relay.connect(relaySide);
  const person = new NetSession(mine, factory, "ann");
  const peers = Array.from(
    { length: computers },
    () => new ComputerPeer(relay, factory, { difficulty: QUICK }),
  );
  return { person, peers };
}

suite("computer peers", () => {
  test("join like anyone else, and take their turns", async (t: TestContext) => {
    const { person, peers } = host(
      (players) =>
        gridWords(dict, bag("catsitcatsitcatsitcatsitcatsit"), { players }),
      1,
    );
    await person.started();
    t.assert.deepStrictEqual(
      person.state!.players!.map((p) => p.name),
      ["ann", "computer"],
    );
    person.handleInput("/pass");
    await until(
      () =>
        person.state!.turn === 0 && person.state!.players![1].score.value > 0,
    );
    // both copies of the game agree
    t.assert.deepStrictEqual(
      peers[0].session.state!.players!.map((p) => p.score.value),
      person.state!.players!.map((p) => p.score.value),
    );
    peers.forEach((p) => p.close());
    person.close();
  });

  test("in games played at once, play every so often for themselves", async (t: TestContext) => {
    const { person, peers } = host((players) => {
      const s = wordSnake(dict, bag("x"), { timeLimit: 0, players });
      s.tileSets.find((t) => t.name === "board")!.tiles = "catxsixxxxxxxxxx"
        .split("")
        .map((l) => new Tile([l]));
      return s;
    }, 2);
    await person.started();
    const found = (i: number) =>
      (person.state!.vars?.[`found:${i}`] as string[] | undefined) ?? [];
    await until(() => found(1).length >= 3 && found(2).length >= 3);
    t.assert.deepStrictEqual(found(0), []);
    peers.forEach((p) => p.close());
    person.close();
  });

  test("come in levels, each playing better and quicker than the last", (t: TestContext) => {
    const levels = DIFFICULTY_NAMES.map((n) => DIFFICULTIES[n]);
    t.assert.deepStrictEqual(DIFFICULTY_NAMES, ["easy", "medium", "hard"]);
    for (let i = 1; i < levels.length; i++) {
      t.assert.ok(levels[i].strength > levels[i - 1].strength);
      t.assert.ok(levels[i].pace < levels[i - 1].pace);
    }
  });
});
