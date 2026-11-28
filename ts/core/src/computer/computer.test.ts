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
import {
  anagrams,
  wordRush,
  wordSnake,
  gridWords,
  mixWords,
  wordGuess,
  wordSearch,
} from "../rulesets/rulesets";
import { computerMove, playInput } from "./computer";
import { Lexicon, wordsFrom } from "./lexicon";
import { placements } from "./finders";
import { NOTATION_2D } from "../rules/grid/placeWord";

/** Lets the computer play the state until it can't, returning the inputs it typed */
function playOut(s: State, limit = 50): { state: State; inputs: string[] } {
  const inputs: string[] = [];
  for (let n = 0; n < limit && !s.over; n++) {
    const move = computerMove(s);
    if (move == null) {
      break;
    }
    inputs.push(move.input);
    s = play(s, move.input);
    if (s.invalidities.length) {
      throw new Error(`${move.input}: ${invalidKeys(s).join(", ")}`);
    }
  }
  return { state: s, inputs };
}

suite("lexicon", () => {
  const lexicon = new Lexicon(["cat", "cats", "act", "tact", "Bad", "a-b"]);

  test("knows its words, and only words of the letters a to z", (t: TestContext) => {
    t.assert.ok(lexicon.contains("cat"));
    t.assert.ok(lexicon.contains("tact"));
    t.assert.ok(!lexicon.contains("ca"));
    t.assert.ok(!lexicon.contains("bad"));
    t.assert.ok(!lexicon.contains("a-b"));
  });

  test("finds every word that can be spelled from letters", (t: TestContext) => {
    const letters = new Map([
      ["c", 1],
      ["a", 1],
      ["t", 1],
    ]);
    const words = (reuse: boolean) =>
      [...wordsFrom(lexicon, letters, { reuse })].map((w) => w.word).sort();
    t.assert.deepStrictEqual(words(false), ["act", "cat"]);
    t.assert.deepStrictEqual(words(true), ["act", "cat", "tact"]);
  });
});

suite("computer gridwords", () => {
  const dict = dictionary("cat", "cats", "scat", "at", "it", "sit", "tic");
  const scores = { c: 3, a: 1, t: 1, s: 1, i: 1, x: 8, z: 10 };

  function newGame(players?: number) {
    const s = gridWords(dict, bag("e".repeat(20), scores), {
      originalBoard: true,
      players,
    });
    for (const hand of s.tileSets.filter((t) => t.name.startsWith("hand"))) {
      setHand(s, hand.name, "catsixz", scores);
    }
    return s;
  }

  test("opens with the best scoring word over the center", (t: TestContext) => {
    const s = newGame();
    const move = computerMove(s);
    // four letters on the center's double word: (3 + 1 + 1 + 1) * 2
    t.assert.strictEqual(move?.points, 12);
    const best = Math.max(
      ...placements(s, { notation: NOTATION_2D, start: 112 }).map(
        (p) => p.word.length,
      ),
    );
    t.assert.strictEqual(best, 4);
    const after = play(s, move!.input);
    t.assert.deepStrictEqual(invalidKeys(after), []);
    t.assert.ok(!tileSet(after, "board").tiles[112].empty);
  });

  test("later plays cross what's on the board, making real words", (t: TestContext) => {
    let s = play(newGame(), "cat 8g");
    setHand(s, "hand", "sixzeee", scores);
    const move = computerMove(s);
    t.assert.ok(move);
    s = play(s, move.input);
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.ok(move.points > 0);
  });

  test("plays for whoever's turn it is", (t: TestContext) => {
    let s = newGame(2);
    s = play(s, computerMove(s)!.input);
    t.assert.strictEqual(s.turn, 1);
    const move = computerMove(s);
    t.assert.ok(move);
    s = play(s, move.input);
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.ok(s.players![1].score.value > 0);
  });

  test("swaps when nothing can be played, or passes when the bag's too small", (t: TestContext) => {
    let s = gridWords(dict, bag("e".repeat(30), scores), { players: 2 });
    setHand(s, "hand:0", "xzxzxzx", scores);
    t.assert.match(computerMove(s)!.input, /^\/swap [xz]{7}$/);
    s = gridWords(dict, bag("eeeeeeeee", scores), { players: 2 });
    setHand(s, "hand:0", "xzxzxzx", scores);
    t.assert.strictEqual(computerMove(s)!.input, "/pass");
  });

  test("weaker computers still make allowed plays", (t: TestContext) => {
    const s = newGame();
    for (let i = 0; i < 10; i++) {
      const move = computerMove(s, { strength: 0 });
      t.assert.deepStrictEqual(invalidKeys(play(s, move!.input)), []);
    }
  });
});

suite("computer wordsnake", () => {
  const dict = dictionary("cat", "cats", "act", "acts", "tact", "scat");

  test("plays the best scoring words it can trace, once each, then stops", (t: TestContext) => {
    const s = wordSnake(dict, bag("abcdefghijklmnop"), { timeLimit: 0 });
    // c a t x
    // s t x x
    // x x x x
    // x x x x
    tileSet(s, "board").tiles = "catxstxxxxxxxxxx"
      .split("")
      .map((l) => new Tile([l]));
    const first = computerMove(s);
    // 3 and 4 letter words both score 1, so it could be any of them
    t.assert.strictEqual(first?.points, 1);
    const { inputs } = playOut(s);
    t.assert.deepStrictEqual([...inputs].sort(), [
      "act",
      "acts",
      "cat",
      "cats",
      "scat",
      "tact",
    ]);
  });
});

suite("computer MixWords", () => {
  test("finds the words using the required letter, longest first", (t: TestContext) => {
    const dict = dictionary("that", "paint", "pant", "hint", "nigh", "ping");
    const s = mixWords(dict, { letters: "tpaighn", minAnswers: 1 });
    const { inputs } = playOut(s);
    t.assert.strictEqual(inputs[0], "paint");
    // "nigh" and "ping" don't have the required t
    t.assert.deepStrictEqual([...inputs].sort(), [
      "hint",
      "paint",
      "pant",
      "that",
    ]);
  });
});

suite("computer wordguess", () => {
  test("narrows down the answer from the marks on its guesses", (t: TestContext) => {
    const dict = dictionary(
      "crane",
      "slate",
      "plane",
      "plate",
      "spate",
      "stale",
      "least",
      "steal",
    );
    for (const answer of ["slate", "steal", "plane"]) {
      const { state, inputs } = playOut(wordGuess(dict, { answer }));
      t.assert.ok(state.over);
      t.assert.strictEqual(inputs[inputs.length - 1], answer);
      t.assert.ok(inputs.length <= 4, inputs.join(", "));
    }
  });

  test("works out the word from counts of right letters alone", (t: TestContext) => {
    const dict = dictionary(
      "crane",
      "slate",
      "plane",
      "plate",
      "spate",
      "stale",
      "least",
      "steal",
    );
    for (const answer of ["slate", "steal", "plane"]) {
      const { state, inputs } = playOut(
        wordGuess(dict, { answer, marks: "counts" }),
      );
      t.assert.deepStrictEqual(labelKeys(state.messages), [
        "message.wordGuessWon",
      ]);
      t.assert.strictEqual(inputs[inputs.length - 1], answer);
    }
  });

  test("guesses every word on several boards", (t: TestContext) => {
    const dict = dictionary(
      "crane",
      "slate",
      "plane",
      "plate",
      "spate",
      "stale",
      "least",
      "steal",
    );
    const answer = ["steal", "plane", "crane", "least"];
    const { state, inputs } = playOut(
      wordGuess(dict, { answer, maxGuesses: 9 }),
    );
    t.assert.ok(state.over);
    t.assert.deepStrictEqual(labelKeys(state.messages), [
      "message.wordGuessWon",
    ]);
    for (const word of answer) {
      t.assert.ok(inputs.includes(word), inputs.join(", "));
    }
  });
});

suite("computer word search", () => {
  test("finds every hidden word", (t: TestContext) => {
    const dict = dictionary("cat", "dog", "bird", "fish", "horse");
    const s = wordSearch(dict, bag("x"), {
      words: ["bird", "fish", "horse"],
      size: 8,
      now: () => 0,
    });
    const { state, inputs } = playOut(s);
    t.assert.strictEqual(inputs.length, 3);
    t.assert.ok(state.over);
  });
});

suite("computer anagrams", () => {
  const dict = dictionary("rate", "tear", "rates", "stare", "treats");

  function withPool(letters: string, players = 2) {
    const s = anagrams(dict, bag(""), { players });
    tileSet(s, "pool").tiles = letters.split("").map((l) => new Tile([l]));
    return s;
  }

  test("claims the longest word in the pool", (t: TestContext) => {
    const s = withPool("ratesx");
    t.assert.match(computerMove(s)!.input, /^(rates|stare)$/);
  });

  test("steals a word by rearranging it, rather than claiming a shorter one", (t: TestContext) => {
    let s = withPool("ratexs");
    s = play(s, "rate");
    t.assert.strictEqual(s.turn, 1);
    // the pool is x s: player 2 can grow rate into rates or stare (taking it)
    const move = computerMove(s);
    t.assert.match(move!.input, /^(stare|rates) rate$/);
    s = play(s, move!.input);
    t.assert.deepStrictEqual(invalidKeys(s), []);
    t.assert.strictEqual(s.players![1].score.value, 5);
    t.assert.strictEqual(s.players![0].score.value, 0);
  });

  test("passes when there's nothing to claim", (t: TestContext) => {
    t.assert.strictEqual(computerMove(withPool("xyz"))!.input, "/pass");
  });
});

suite("computer wordrush", () => {
  const dict = dictionary("cat", "bat", "ab", "at");

  function newGame(hand: string, bagLetters = "xxxxxx", players?: number) {
    const s = wordRush(dict, bag(bagLetters), {
      handSize: hand.length,
      gridSize: 9,
      players,
    });
    for (const h of s.tileSets.filter((t) => t.name.startsWith("hand"))) {
      setHand(s, h.name, hand);
    }
    return s;
  }

  test("plans plays that use up the hand, then draws", (t: TestContext) => {
    // "bat" first would leave a c with nowhere to go; "cat" then "ab" uses everything
    let s = newGame("catb");
    const inputs: string[] = [];
    while (tileSet(s, "hand").filledCount > 0) {
      const move = computerMove(s);
      t.assert.ok(move, `stuck after ${inputs.join(", ")}`);
      inputs.push(move.input);
      s = play(s, move.input);
      t.assert.deepStrictEqual(invalidKeys(s), []);
    }
    t.assert.strictEqual(computerMove(s)?.input, "/draw");
    t.assert.strictEqual(play(s, "/draw").score.value, 1);
  });

  test("swaps a letter it can't place", (t: TestContext) => {
    const s = play(newGame("cat"), "cat 5d");
    setHand(s, "hand", "q");
    t.assert.strictEqual(computerMove(s)?.input, "/swap q");
  });

  test("plays its own hand in a game played at once", (t: TestContext) => {
    const s = newGame("cat", "xxxxxxxxxxxx", 2);
    setHand(s, "hand:1", "bat");
    const move = computerMove(s, { player: 1 });
    t.assert.match(move!.input, /^bat /);
    const after = playInput({ ...s, turn: 1 }, move!.input);
    t.assert.deepStrictEqual(invalidKeys(after), []);
    t.assert.strictEqual(tileSet(after, "hand:1").filledCount, 0);
    t.assert.strictEqual(tileSet(after, "hand:0").filledCount, 3);
  });
});
