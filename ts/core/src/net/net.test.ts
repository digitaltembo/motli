import test, { suite, TestContext } from "node:test";
import { random, seededRandom, withRandom } from "../random";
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
import { Channel, channelPair } from "./channel";
import {
  ClientMessage,
  LineDecoder,
  encodeLine,
  parseClientMessage,
  parseServerMessage,
  ServerMessage,
} from "./protocol";
import { Relay } from "./relay";
import { ChatEvent, GameFactory, NetSession, parseChat } from "./session";

/** Lets queued messages be delivered */
const flush = () => new Promise((resolve) => setImmediate(resolve));

suite("protocol", () => {
  test("validates messages", (t: TestContext) => {
    t.assert.deepStrictEqual(
      parseClientMessage({ type: "submit", input: "cat" }),
      {
        type: "submit",
        input: "cat",
      },
    );
    t.assert.strictEqual(
      parseClientMessage({ type: "submit", input: 3 }),
      null,
    );
    t.assert.strictEqual(parseClientMessage({ type: "nope" }), null);
    t.assert.strictEqual(parseClientMessage("join"), null);
    t.assert.deepStrictEqual(
      parseServerMessage({
        type: "play",
        seq: 1,
        player: 0,
        input: "x",
        at: 5,
        extra: 1,
      }),
      { type: "play", seq: 1, player: 0, input: "x", at: 5 },
    );
    t.assert.strictEqual(parseServerMessage({ type: "play", seq: "1" }), null);
  });

  test("frames messages as lines of JSON, across chunks", (t: TestContext) => {
    const decoder = new LineDecoder();
    const line = encodeLine({ type: "join", name: "ann" });
    t.assert.deepStrictEqual(decoder.push(line.substring(0, 5)), []);
    t.assert.deepStrictEqual(
      decoder.push(line.substring(5) + "not json\n" + line),
      [{ type: "join", name: "ann" }, undefined, { type: "join", name: "ann" }],
    );
  });
});

suite("random", () => {
  test("seeded sources repeat, and withRandom restores the previous source", (t: TestContext) => {
    const draw = (seed: number) =>
      withRandom(seededRandom(seed), () => [random(), random(), random()]);
    t.assert.deepStrictEqual(draw(42), draw(42));
    t.assert.notDeepStrictEqual(draw(42), draw(43));
    const fixed = () => 0.5;
    withRandom(fixed, () => {
      draw(1);
      t.assert.strictEqual(random(), 0.5);
    });
  });
});

suite("networked play", () => {
  const dict = dictionary("cat", "at", "it", "cats");
  const factory: GameFactory = (config) => (players) => {
    const s = gridWords(dict, bag((config as { bag: string }).bag), {
      players,
    });
    // known racks, so the tests know what can be played; refills are random
    setHand(s, "hand:0", "catsixz");
    setHand(s, "hand:1", "itsdogx");
    return s;
  };
  const config = {
    bag: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz",
  };

  function connect(relay: Relay, name: string) {
    const [client, server] = channelPair<ClientMessage, ServerMessage>();
    relay.connect(server);
    const session = new NetSession(client, factory, name);
    const plays: string[] = [];
    session.addTypedListener("play", ({ input }) => plays.push(input));
    return { session, client, plays };
  }

  async function startGame(players = 2) {
    const relay = new Relay({ players, config, seed: 7 });
    const peers = ["ann", "bob", "cy"]
      .slice(0, players)
      .map((n) => connect(relay, n));
    await flush();
    return { relay, peers };
  }

  const rack = (s: State | undefined, i: number) =>
    tileSet(s!, `hand:${i}`)
      .tiles.map((tile) => tile.toString())
      .join("");

  test("starts once everyone joins, with the same game everywhere", async (t: TestContext) => {
    const relay = new Relay({ players: 2, config, seed: 7 });
    const ann = connect(relay, "ann");
    const lobby: number[] = [];
    ann.session.addTypedListener("lobby", ({ players }) =>
      lobby.push(players.length),
    );
    await flush();
    t.assert.strictEqual(ann.session.state, undefined);
    const bob = connect(relay, "bob");
    await flush();
    t.assert.deepStrictEqual(lobby, [1, 2]);
    t.assert.ok(relay.isStarted);
    t.assert.deepStrictEqual([ann.session.me, bob.session.me], [0, 1]);
    const started = ann.session.state as State | undefined;
    t.assert.deepStrictEqual(
      started?.players?.map((p) => p.name),
      ["ann", "bob"],
    );
    t.assert.strictEqual(
      rack(ann.session.state, 0),
      rack(bob.session.state, 0),
    );
    t.assert.strictEqual(
      tileSet(ann.session.state!, "bag").tiles.map(String).join(""),
      tileSet(bob.session.state!, "bag").tiles.map(String).join(""),
    );
  });

  test("applies plays everywhere in the same order, drawing the same tiles", async (t: TestContext) => {
    const { peers } = await startGame();
    const [ann, bob] = peers;
    ann.session.handleInput("cat 8h");
    await flush();
    t.assert.deepStrictEqual(ann.plays, ["cat 8h"]);
    t.assert.deepStrictEqual(bob.plays, ["cat 8h"]);
    for (const { session } of peers) {
      t.assert.strictEqual(session.state?.turn, 1);
      t.assert.ok((session.state?.players?.[0].score.value ?? 0) > 0);
    }
    // ann's rack was refilled from the bag identically in both copies
    t.assert.strictEqual(
      rack(ann.session.state, 0),
      rack(bob.session.state, 0),
    );
    t.assert.ok(bob.session.isMyTurn && !ann.session.isMyTurn);

    bob.session.handleInput("it j7");
    await flush();
    t.assert.deepStrictEqual(ann.plays, ["cat 8h", "it j7"]);
    t.assert.strictEqual(
      rack(ann.session.state, 1),
      rack(bob.session.state, 1),
    );
    t.assert.strictEqual(ann.session.state?.turn, 0);
  });

  test("keeps invalid plays, plays out of turn, and choices local", async (t: TestContext) => {
    const { peers } = await startGame();
    const [ann, bob] = peers;
    const local: string[][] = [];
    bob.session.addTypedListener("local", (s) => local.push(invalidKeys(s)));

    bob.session.handleInput("it");
    await flush();
    t.assert.deepStrictEqual(local, [["invalid.notYourTurn"]]);
    t.assert.deepStrictEqual(ann.plays, []);

    ann.session.handleInput("dog");
    await flush();
    t.assert.ok(invalidKeys(ann.session.state!).length > 0);
    t.assert.deepStrictEqual(bob.plays, []);
    t.assert.strictEqual(ann.session.state?.turn, 0);

    ann.session.handleInput("cat 8h");
    await flush();
    // "it" fits in several places, so bob chooses one before anything is sent
    bob.session.handleInput("it");
    await flush();
    t.assert.ok((bob.session.state?.choices?.length ?? 0) > 1);
    t.assert.deepStrictEqual(ann.plays, ["cat 8h"]);
    const chosen = bob.session.state!.choices![0].input;
    bob.session.handleInput("1");
    await flush();
    t.assert.deepStrictEqual(ann.plays, ["cat 8h", chosen]);
    t.assert.strictEqual(ann.session.state?.turn, 0);
  });

  test("watchers follow the game without taking a seat, and can't play", async (t: TestContext) => {
    const relay = new Relay({ players: 2, config, seed: 7 });
    const [client, server] = channelPair<ClientMessage, ServerMessage>();
    relay.connect(server);
    const board = new NetSession(client, factory, "board", { watch: true });
    const watched: string[] = [];
    board.addTypedListener("play", ({ input }) => watched.push(input));
    const lobby: string[][] = [];
    board.addTypedListener("lobby", ({ players }) =>
      lobby.push(players.map((p) => p.name)),
    );
    await flush();
    t.assert.deepStrictEqual(lobby, [[]]);
    const ann = connect(relay, "ann");
    await flush();
    t.assert.ok(!relay.isStarted);
    const bob = connect(relay, "bob");
    await flush();
    t.assert.deepStrictEqual(lobby, [[], ["ann"], ["ann", "bob"]]);
    t.assert.ok(relay.isStarted);
    t.assert.strictEqual(board.me, -1);
    t.assert.ok(!board.isMyTurn);
    t.assert.deepStrictEqual(
      board.state?.players?.map((p) => p.name),
      ["ann", "bob"],
    );

    ann.session.handleInput("cat 8h");
    await flush();
    t.assert.deepStrictEqual(watched, ["cat 8h"]);
    t.assert.strictEqual(rack(board.state, 0), rack(ann.session.state, 0));

    const local: string[][] = [];
    board.addTypedListener("local", (s) => local.push(invalidKeys(s)));
    board.handleInput("it j7");
    board.handleInput("/m hello");
    await flush();
    t.assert.deepStrictEqual(local, [
      ["invalid.watching"],
      ["invalid.watching"],
    ]);
    t.assert.deepStrictEqual(bob.plays, ["cat 8h"]);

    // the relay refuses watchers' plays too, even sent directly
    const errors: string[] = [];
    board.addTypedListener("error", (e) => errors.push(e));
    client.send({ type: "submit", input: "it j7" });
    await flush();
    t.assert.strictEqual(errors.length, 1);
    t.assert.deepStrictEqual(bob.plays, ["cat 8h"]);

    // players' chat reaches the board
    const chat: string[] = [];
    board.addTypedListener("chat", ({ text }) => chat.push(text));
    bob.session.handleInput("/m nice");
    await flush();
    t.assert.deepStrictEqual(chat, ["nice"]);

    // and the board leaving doesn't end the game
    const left: string[] = [];
    ann.session.addTypedListener("left", ({ name }) => left.push(name));
    board.close();
    await flush();
    t.assert.deepStrictEqual(left, []);
    bob.session.handleInput("it j7");
    await flush();
    t.assert.deepStrictEqual(ann.plays, ["cat 8h", "it j7"]);
  });

  test("passes non-game commands to the surface", async (t: TestContext) => {
    const { peers } = await startGame();
    const commands: string[] = [];
    peers[1].session.addTypedListener("unhandledCommand", ([cmd]) =>
      commands.push(cmd),
    );
    peers[1].session.handleInput("/help");
    t.assert.deepStrictEqual(commands, ["help"]);
  });

  test("parses chat commands", (t: TestContext) => {
    t.assert.deepStrictEqual(parseChat("/m hi  there "), { text: "hi  there" });
    t.assert.deepStrictEqual(parseChat("/message hi"), { text: "hi" });
    t.assert.deepStrictEqual(parseChat("/m:bob psst"), {
      text: "psst",
      to: "bob",
    });
    t.assert.deepStrictEqual(parseChat("/m"), { text: "" });
    t.assert.strictEqual(parseChat("/messages hi"), undefined);
    t.assert.strictEqual(parseChat("/swap m"), undefined);
    t.assert.strictEqual(parseChat("m hi"), undefined);
  });

  test("sends chat to everyone, or privately to one player", async (t: TestContext) => {
    const { peers } = await startGame(3);
    const chats = peers.map(({ session }) => {
      const got: ChatEvent[] = [];
      session.addTypedListener("chat", (c) => got.push(c));
      return got;
    });
    const before = peers[1].session.state;
    // anyone can chat, whoever's turn it is
    peers[1].session.handleInput("/m hello all");
    await flush();
    t.assert.strictEqual(peers[1].session.state, before);
    t.assert.deepStrictEqual(chats, [
      [{ from: "bob", text: "hello all", mine: false }],
      [{ from: "bob", text: "hello all", mine: true }],
      [{ from: "bob", text: "hello all", mine: false }],
    ]);
    chats.forEach((c) => c.splice(0));

    // by name, ignoring case, or by a unique start of one
    peers[0].session.handleInput("/m:CY psst");
    peers[2].session.handleInput("/m:b hi bob");
    await flush();
    t.assert.deepStrictEqual(chats, [
      [{ from: "ann", text: "psst", to: "cy", mine: true }],
      [{ from: "cy", text: "hi bob", to: "bob", mine: false }],
      [
        { from: "ann", text: "psst", to: "cy", mine: false },
        { from: "cy", text: "hi bob", to: "bob", mine: true },
      ],
    ]);
    // the game is untouched
    t.assert.deepStrictEqual(peers[0].session.state?.turn, 0);
  });

  test("rejects chat to no one, or no one in particular", async (t: TestContext) => {
    const relay = new Relay({ players: 3, config, seed: 7 });
    const peers = ["ann", "bob", "bea"].map((n) => connect(relay, n));
    await flush();
    const ann = peers[0].session;
    let chats = 0;
    ann.addTypedListener("chat", () => chats++);
    ann.handleInput("/m:b hi");
    t.assert.deepStrictEqual(invalidKeys(ann.state!), [
      "invalid.ambiguousPlayer",
    ]);
    ann.handleInput("/m:zed hi");
    t.assert.deepStrictEqual(invalidKeys(ann.state!), ["invalid.noSuchPlayer"]);
    ann.handleInput("/m:ann hi");
    t.assert.deepStrictEqual(invalidKeys(ann.state!), ["invalid.noSuchPlayer"]);
    ann.handleInput("/m:bob");
    t.assert.deepStrictEqual(invalidKeys(ann.state!), ["invalid.chatFormat"]);
    await flush();
    t.assert.strictEqual(chats, 0);
  });

  test("ends the game when a player leaves", async (t: TestContext) => {
    const { peers } = await startGame(3);
    const [ann, bob, cy] = peers;
    bob.client.close();
    await flush();
    for (const { session } of [ann, cy]) {
      t.assert.ok(session.state?.over);
      t.assert.ok(
        labelKeys(session.state?.messages).includes("message.playerLeft"),
      );
    }
    ann.session.handleInput("cat");
    await flush();
    t.assert.deepStrictEqual(invalidKeys(ann.session.state!), [
      "invalid.gameOver",
    ]);
  });

  test("replays the game once it's over, once however many ask", async (t: TestContext) => {
    const { peers } = await startGame();
    const [ann, bob] = peers;
    const starts: number[] = [];
    bob.session.addTypedListener("start", () => starts.push(starts.length));
    const local: string[][] = [];
    ann.session.addTypedListener("local", (s) => local.push(invalidKeys(s)));

    ann.session.handleInput("/replay");
    await flush();
    t.assert.deepStrictEqual(local, [["invalid.notOver"]]);

    ann.session.handleInput("cat 8h");
    await flush();
    bob.session.handleInput("/end");
    await flush();
    t.assert.ok(ann.session.state?.over && bob.session.state?.over);

    // both ask at once; the game starts again only once
    ann.session.handleInput("/replay");
    bob.session.handleInput("/replay");
    await flush();
    t.assert.deepStrictEqual(starts, [0]);
    for (const { session } of peers) {
      t.assert.ok(!session.state?.over);
      t.assert.strictEqual(session.state?.turn, 0);
      t.assert.deepStrictEqual(
        session.state?.players?.map((p) => [p.name, p.score.value]),
        [
          ["ann", 0],
          ["bob", 0],
        ],
      );
    }
    t.assert.strictEqual(
      tileSet(ann.session.state!, "bag").tiles.map(String).join(""),
      tileSet(bob.session.state!, "bag").tiles.map(String).join(""),
    );

    // plays are numbered afresh, and still reach everyone
    ann.session.handleInput("cat 8h");
    await flush();
    t.assert.deepStrictEqual(bob.plays.slice(-1), ["cat 8h"]);
    t.assert.strictEqual(bob.session.state?.turn, 1);
  });

  test("doesn't replay once a player has left", async (t: TestContext) => {
    const { peers } = await startGame(3);
    const [ann, bob] = peers;
    bob.client.close();
    await flush();
    ann.session.handleInput("/replay");
    await flush();
    t.assert.deepStrictEqual(invalidKeys(ann.session.state!), [
      "invalid.replayLeft",
    ]);
  });

  test("turns away players once started, and keeps names distinct", async (t: TestContext) => {
    const relay = new Relay({ players: 2, config });
    const a = connect(relay, "ann");
    const b = connect(relay, "ann");
    await flush();
    t.assert.deepStrictEqual(
      a.session.state?.players?.map((p) => p.name),
      ["ann", "ann (2)"],
    );
    const late = connect(relay, "cy");
    const errors: string[] = [];
    late.session.addTypedListener("error", (e) => errors.push(e));
    await flush();
    t.assert.deepStrictEqual(errors, ["The game has already started"]);
    t.assert.ok(b.session.state);
  });

  test("rejects malformed messages", async (t: TestContext) => {
    const relay = new Relay({ players: 2, config });
    const [client, server] = channelPair<unknown, ServerMessage>();
    relay.connect(server as Channel<ServerMessage, ClientMessage>);
    const received: unknown[] = [];
    client.onMessage((m) => received.push(m));
    client.send({ type: "submit" });
    client.send({ type: "submit", input: "cat" });
    await flush();
    t.assert.deepStrictEqual(received, [
      { type: "error", message: "Invalid message" },
      { type: "error", message: "The game hasn't started yet" },
    ]);
  });
});
