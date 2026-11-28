import test, { suite, TestContext } from "node:test";
import { TILE_COLOR } from "../TileSet";
import { State } from "../types";
import {
  dictionary,
  invalidKeys,
  labelKeys,
  play,
  tileSet,
} from "../testUtils";
import {
  evaluateGuess,
  markCounts,
  pickAnswer,
  pickAnswers,
  wordGuess,
} from "./rulesets";

const { correct: G, present: Y, absent: X } = TILE_COLOR;
const dict = dictionary("crane", "slate", "tests", "eerie", "speed", "abbey");

suite("wordguess evaluateGuess", () => {
  test("all correct", (t: TestContext) => {
    t.assert.deepStrictEqual(evaluateGuess("slate", "slate"), [G, G, G, G, G]);
  });
  test("mixed", (t: TestContext) => {
    t.assert.deepStrictEqual(evaluateGuess("crane", "slate"), [X, X, G, X, G]);
  });
  test("repeated letters only marked as many times as they appear", (t: TestContext) => {
    // answer has one e that isn't matched exactly; only the first extra e is yellow
    t.assert.deepStrictEqual(evaluateGuess("eerie", "speed"), [Y, Y, X, X, X]);
    t.assert.deepStrictEqual(evaluateGuess("speed", "abbey"), [X, X, X, G, X]);
  });
});

suite("wordguess game", () => {
  test("picks an answer of the right length from both dictionaries", (t: TestContext) => {
    const answers = dictionary("slate", "zzzzz", "sea");
    for (let i = 0; i < 10; i++) {
      t.assert.strictEqual(pickAnswer(dict, 5, answers), "slate");
    }
  });

  test("rejects non-words and wrong lengths without using a guess", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate" });
    s = play(s, "xxxxx");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.playAreaIsNotRealWord"]);
    s = play(s, "abc");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.wrongLength"]);
    t.assert.strictEqual(tileSet(s, "board").filledCount, 0);
  });

  test("colors guesses and the keyboard, and wins", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate" });
    s = play(s, "crane");
    const board = tileSet(s, "board");
    t.assert.deepStrictEqual(
      board.tiles.slice(0, 5).map((tile) => tile.colors[0]),
      [X, X, G, X, G],
    );
    const key = (l: string) =>
      tileSet(s, "keyboard").tiles.find((k) => k.values[0] === l)?.colors[0];
    t.assert.strictEqual(key("c"), X);
    t.assert.strictEqual(key("a"), G);
    t.assert.strictEqual(key("s"), undefined);
    t.assert.ok(!s.over);

    s = play(s, "SLATE");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordGuessWon"]);
    t.assert.strictEqual(s.score.value, 5);
    s = play(s, "crane");
    t.assert.deepStrictEqual(invalidKeys(s), ["invalid.gameOver"]);
  });

  test("loses after running out of guesses", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate", maxGuesses: 2 });
    s = play(s, "crane", "tests");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordGuessLost"]);
  });
});

suite("wordguess with several words", () => {
  const color = (s: State, set: string, from: number, to: number) =>
    tileSet(s, set)
      .tiles.slice(from, to)
      .map((tile) => tile.colors[0]);

  test("picks different answers", (t: TestContext) => {
    for (let i = 0; i < 10; i++) {
      const words = pickAnswers(dict, 5, 6);
      t.assert.strictEqual(new Set(words).size, 6);
    }
    t.assert.throws(() => pickAnswers(dict, 5, 7), /Only 6/);
  });

  test("has a board per word, with more guesses by default", (t: TestContext) => {
    const s = wordGuess(dict, { words: 4 });
    const boards = s.tileSets.filter((set) => set.name.startsWith("board"));
    t.assert.deepStrictEqual(
      boards.map((b) => b.name),
      ["board-1", "board-2", "board-3", "board-4"],
    );
    t.assert.ok(boards.every((b) => b.tiles.length === 5 * 9));
  });

  test("guesses go on every unsolved board, and solving all wins", (t: TestContext) => {
    let s = wordGuess(dict, { answer: ["slate", "crane"] });
    s = play(s, "crane");
    t.assert.deepStrictEqual(color(s, "board-1", 0, 5), [X, X, G, X, G]);
    t.assert.deepStrictEqual(color(s, "board-2", 0, 5), [G, G, G, G, G]);
    const key = (l: string) =>
      tileSet(s, "keyboard").tiles.find((k) => k.values[0] === l)?.colors;
    t.assert.deepStrictEqual(key("c"), [X, G]);
    t.assert.deepStrictEqual(key("s"), []);
    t.assert.ok(!s.over);

    s = play(s, "tests");
    t.assert.strictEqual(tileSet(s, "board-1").filledCount, 10);
    t.assert.strictEqual(tileSet(s, "board-2").filledCount, 5);
    t.assert.deepStrictEqual(key("s"), [Y, 0]);

    s = play(s, "slate");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordGuessWon"]);
    // 6 rows: solved in the first (6 points) and the third (4 points)
    t.assert.strictEqual(s.score.value, 10);
  });

  test("loses with any word unguessed", (t: TestContext) => {
    let s = wordGuess(dict, { answer: ["slate", "crane"], maxGuesses: 2 });
    s = play(s, "crane", "tests");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), [
      "message.wordGuessLostMany",
    ]);
  });
});

suite("wordguess marking only how many letters are right", () => {
  const colors = (s: State, set: string, from: number, to: number) =>
    tileSet(s, set)
      .tiles.slice(from, to)
      .map((tile) => tile.colors[0]);

  test("counts right places first, then letters elsewhere", (t: TestContext) => {
    t.assert.deepStrictEqual(markCounts([X, Y, G, X, G]), [G, G, Y, 0, 0]);
  });

  test("marks beside the guess, not its letters or keys", (t: TestContext) => {
    let s = wordGuess(dict, { answer: "slate", marks: "counts" });
    const marks = tileSet(s, "marks");
    t.assert.strictEqual(marks.display?.beside, "board");
    t.assert.strictEqual(marks.tiles.length, 30);

    s = play(s, "tests");
    t.assert.deepStrictEqual(colors(s, "board", 0, 5), [
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    const want = markCounts(evaluateGuess("tests", "slate"));
    t.assert.deepStrictEqual(
      colors(s, "marks", 0, 5),
      want.map((c) => (c === 0 ? undefined : c)),
    );
    t.assert.ok(tileSet(s, "marks").tiles.every((tile) => tile.empty));
    // keys are only marked as used
    const key = (l: string) =>
      tileSet(s, "keyboard").tiles.find((k) => k.values[0] === l)?.colors;
    for (const l of "tes") {
      t.assert.deepStrictEqual(key(l), [TILE_COLOR.used]);
    }
    t.assert.deepStrictEqual(key("a"), []);

    s = play(s, "slate");
    t.assert.ok(s.over);
    t.assert.deepStrictEqual(labelKeys(s.messages), ["message.wordGuessWon"]);
    t.assert.deepStrictEqual(colors(s, "marks", 5, 10), [G, G, G, G, G]);
  });

  test("with several words, each board has its marks", (t: TestContext) => {
    let s = wordGuess(dict, { answer: ["slate", "crane"], marks: "counts" });
    s = play(s, "crane");
    t.assert.strictEqual(tileSet(s, "marks-1").display?.beside, "board-1");
    t.assert.deepStrictEqual(colors(s, "marks-1", 0, 5), [
      G,
      G,
      undefined,
      undefined,
      undefined,
    ]);
    t.assert.deepStrictEqual(colors(s, "marks-2", 0, 5), [G, G, G, G, G]);
  });
});
