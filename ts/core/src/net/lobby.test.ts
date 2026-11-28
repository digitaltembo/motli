import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isLobbyCode,
  lobbyAddress,
  parseLobbyAddress,
  serverUrl,
  withServerIce,
} from "./lobby";

test("lobby codes", () => {
  assert.ok(isLobbyCode("K7QXM"));
  assert.ok(isLobbyCode("k7q-xm"));
  // 0, 1, I, L and O aren't used
  assert.ok(!isLobbyCode("K7Q0M"));
  assert.ok(!isLobbyCode("K7QX"));
  assert.ok(!isLobbyCode("motli:abc"));
});

test("server addresses", () => {
  assert.equal(serverUrl("motli.example"), "https://motli.example");
  assert.equal(serverUrl("motli.example/"), "https://motli.example");
  assert.equal(serverUrl("localhost:8787"), "http://localhost:8787");
  assert.equal(serverUrl("127.0.0.1:8787"), "http://127.0.0.1:8787");
  assert.equal(serverUrl("http://motli.example"), "http://motli.example");
  assert.equal(serverUrl("example.com/motli"), "https://example.com/motli");
  assert.throws(() => serverUrl("not a server"));
});

test("lobby addresses", () => {
  const cases: [string, { server: string; code: string } | undefined][] = [
    ["motli.example/K7QXM", { server: "https://motli.example", code: "K7QXM" }],
    ["motli.example/k7qxm", { server: "https://motli.example", code: "K7QXM" }],
    [
      "https://motli.example/?lobby=K7QXM",
      { server: "https://motli.example", code: "K7QXM" },
    ],
    [
      "localhost:8787/K7QXM",
      { server: "http://localhost:8787", code: "K7QXM" },
    ],
    [
      "example.com/games/motli/K7QXM",
      { server: "https://example.com/games/motli", code: "K7QXM" },
    ],
    // not lobbies: socket paths, invite codes, servers without a code
    ["/tmp/motli.sock", undefined],
    ["./motli.example/K7QXM", undefined],
    ["motli:abcdef", undefined],
    ["motli.example", undefined],
    ["motli.example/K7Q0M", undefined],
  ];
  for (const [text, want] of cases) {
    assert.deepEqual(parseLobbyAddress(text), want, text);
  }
});

test("lobby addresses round trip, as short as they can be", () => {
  assert.equal(
    lobbyAddress("https://motli.example", "K7QXM"),
    "motli.example/K7QXM",
  );
  assert.equal(lobbyAddress("localhost:8787", "K7QXM"), "localhost:8787/K7QXM");
  assert.equal(
    lobbyAddress("http://motli.example", "K7QXM"),
    "http://motli.example/K7QXM",
  );
  for (const server of [
    "motli.example",
    "http://motli.example",
    "localhost:8787",
    "example.com/motli",
  ]) {
    assert.deepEqual(parseLobbyAddress(lobbyAddress(server, "K7QXM")), {
      server: serverUrl(server),
      code: "K7QXM",
    });
  }
});

test("the server's ICE servers join the player's", () => {
  const server = {
    stun: ["stun:motli.example:3478"],
    turn: { urls: "turn:motli.example:3478", username: "u", credential: "c" },
  };
  assert.deepEqual(withServerIce({ stun: ["stun:a"] }, server), {
    stun: ["stun:motli.example:3478", "stun:a"],
    turn: server.turn,
  });
  const mine = { stun: [], turn: { urls: "turn:mine" } };
  assert.equal(withServerIce(mine, server).turn, mine.turn);
  assert.equal(withServerIce(mine), mine);
});
