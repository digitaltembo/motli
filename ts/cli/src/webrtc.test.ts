import test, { suite, TestContext } from "node:test";
import {
  BasicDictionary,
  channelPair,
  ClientMessage,
  NetSession,
  Relay,
  gridWords,
  ServerMessage,
  State,
  Tile,
  TileSet,
} from "@motli/core";
import {
  acceptInvite,
  createInvite,
  decodeCode,
  encodeCode,
  IceOpts,
} from "./webrtc";

// peers on the same machine connect over local addresses, with no STUN server needed
const ice: IceOpts = { stun: [] };

const waitFor = async (check: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) {
      throw new Error("timed out");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

suite("webrtc codes", () => {
  test("round trip, and explain what's wrong with bad pastes", (t: TestContext) => {
    const code = encodeCode({ type: "offer", sdp: "v=0\r\nexample" });
    t.assert.match(code, /^motli:[A-Za-z0-9_-]+$/);
    // line breaks from wrapping in a terminal or chat are ignored
    const wrapped = code.substring(0, 10) + "\n " + code.substring(10);
    t.assert.deepStrictEqual(decodeCode(wrapped, "offer"), {
      type: "offer",
      sdp: "v=0\r\nexample",
    });
    t.assert.throws(() => decodeCode(code, "answer"), /invite code/);
    t.assert.throws(() => decodeCode("hello", "offer"), /isn't a motli code/);
    t.assert.throws(() => decodeCode("motli:AAAA", "offer"), /damaged/);
  });
});

suite("webrtc channels", () => {
  test("keep messages that arrive before anyone listens", async (t: TestContext) => {
    const invite = await createInvite(ice);
    const joined = await acceptInvite<ClientMessage, ServerMessage>(
      invite.code,
      ice,
    );
    const [host, player] = await Promise.all([
      invite.accept<ServerMessage, ClientMessage>(joined.reply),
      joined.channel,
    ]);
    player.send({ type: "join", name: "early" });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const received: unknown[] = [];
    host.onMessage((m) => received.push(m));
    host.close();
    player.close();
    t.assert.deepStrictEqual(received, [{ type: "join", name: "early" }]);
  });
});

suite("webrtc games", () => {
  const dict = new BasicDictionary(["cat", "it"].map((word) => ({ word })));
  const letters = "abcdefghijklmnopqrstuvwxyz".repeat(3);
  const factory = () => (players: string[]) => {
    const s = gridWords(
      dict,
      new TileSet(
        "bag",
        letters.split("").map((l) => new Tile([l], { score: 1 })),
      ),
      { players },
    );
    s.tileSets.find((set) => set.name === "hand:0")!.tiles = "catsixz"
      .split("")
      .map((l) => new Tile([l], { score: 1 }));
    return s;
  };
  const rack = (s: State | undefined, i: number) =>
    s?.tileSets
      .find((set) => set.name === `hand:${i}`)
      ?.tiles.map(String)
      .join("");

  test("plays a game between a host and a player over a data channel", async (t: TestContext) => {
    const relay = new Relay({ players: 2, config: null });
    const [mine, relaySide] = channelPair<ClientMessage, ServerMessage>();
    relay.connect(relaySide);
    const ann = new NetSession(mine, factory, "ann");

    // the codes would be copied between terminals
    const invite = await createInvite(ice);
    const joined = await acceptInvite<ClientMessage, ServerMessage>(
      invite.code,
      ice,
    );
    // compact codes, short enough to paste in one message or scan as a QR code
    for (const code of [invite.code, joined.reply]) {
      t.assert.match(code, /^motli1:[A-Za-z0-9_-]+$/);
      t.assert.ok(code.length < 200, `${code.length} characters`);
    }
    const [hostSide, bobSide] = await Promise.all([
      invite.accept<ServerMessage, ClientMessage>(joined.reply),
      joined.channel,
    ]);
    relay.connect(hostSide);
    const bob = new NetSession(bobSide, factory, "bob");

    await Promise.all([ann.started(), bob.started()]);
    t.assert.deepStrictEqual(
      bob.state?.players?.map((p) => p.name),
      ["ann", "bob"],
    );
    t.assert.strictEqual(rack(ann.state, 1), rack(bob.state, 1));

    ann.handleInput("cat 8h");
    await waitFor(() => bob.state?.turn === 1);
    t.assert.strictEqual(bob.state?.players?.[0].score.value, 6);
    t.assert.strictEqual(rack(ann.state, 0), rack(bob.state, 0));

    // bob leaving ends the game for ann
    bob.close();
    await waitFor(() => ann.state?.over === true);
    hostSide.close();
  });
});
