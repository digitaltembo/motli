import { Dictionary, Label, Score, State } from "../types";
import { now } from "../clock";
import {
  addScore,
  isMultiplayer,
  makePlayers,
  setScore,
  standings,
} from "../rules/turns";
import { realWord } from "../rules/validators/realWord";
import { clear } from "../rules/submit/clear";
import { Tile, TileSet } from "../TileSet";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import {
  commandRule,
  enterRule,
  submissionRule,
  validationRule,
} from "../rules/events";
import { findPath } from "../rules/grid/coords";
import {
  addMessages,
  addValidationErrors,
  announce,
  getTileSet,
  getVar,
  setVar,
  stage,
} from "../rules/utils";

export type BoggleOpts = {
  /** Width and height of the board */
  size: number;
  /** Minimum word length */
  minLength: number;
  /** Seconds until the game ends; 0 for no limit */
  timeLimit: number;
  /** Turn "q" tiles into "qu", since a lone q is nearly unplayable */
  quTiles: boolean;
  /** Clock, for testing; defaults to the shared game clock */
  now: () => number;
  /**
   * Names of the players, or how many there are, for games played at the same time on
   * separate screens. Words found by more than one player score nothing
   */
  players: string[] | number;
};

/** Standard boggle scoring by word length */
export function boggleWordScore(length: number) {
  if (length < 3) return 0;
  if (length <= 4) return 1;
  if (length === 5) return 2;
  if (length === 6) return 3;
  if (length === 7) return 5;
  return 11;
}

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

/**
 * Find words by tracing paths of adjacent tiles (including diagonals) on the board,
 * using each tile at most once per word. Longer words score more
 */
export function boggle(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<BoggleOpts> = {},
): State {
  const size = opts.size ?? 4;
  const minLength = opts.minLength ?? 3;
  const timeLimit = opts.timeLimit ?? 180;
  const clock = opts.now ?? now;
  const players = makePlayers(opts.players);

  const board = tiles.clone().selectRandom("board", size * size);
  if (opts.quTiles ?? true) {
    board.tiles = board.tiles.map((t) =>
      t.values.length === 1 && t.values[0] === "q"
        ? new Tile(["qu"], { score: t.score })
        : t,
    );
  }
  board.dimensions = [size];
  board.display = { style: "hand", boxed: true };

  // the word currently being traced, duplicated from the board
  const playArea = TileSet.empty("playArea", size * size);
  playArea.display = { style: "hidden" };

  const endTime = timeLimit > 0 ? clock() + timeLimit * 1000 : null;

  /** Words found by the acting player */
  const foundKey = (s: State) =>
    isMultiplayer(s) ? `found:${s.turn ?? 0}` : "found";
  const foundBy = (s: State, player?: number): string[] =>
    getVar(s, player == null ? foundKey(s) : `found:${player}`, []);

  const gameOver = (s: State) => {
    if (!isMultiplayer(s)) {
      const found = foundBy(s);
      return addMessages(
        { ...s, over: true },
        {
          key: "message.boggleOver",
          opts: { score: `${s.score.value}`, count: `${found.length}` },
        },
      );
    }
    // words found by more than one player don't count
    const lists = (s.players ?? []).map((_, i) => foundBy(s, i));
    const counts = new Map<string, number>();
    lists.flat().forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1));
    const shared = [...counts.keys()].filter((w) => counts.get(w)! > 1).sort();
    s = { ...s, over: true };
    const summaries: Label[] = [];
    lists.forEach((words, i) => {
      const unique = words.filter((w) => counts.get(w) === 1).sort();
      const points = unique.reduce(
        (acc, w) => acc + boggleWordScore(w.length),
        0,
      );
      s = setScore(s, new Score({ basePoints: points }), i);
      summaries.push({
        key: "message.boggleSummary",
        opts: {
          name: s.players?.[i].name ?? "",
          words: unique.join(", ") || "none",
          points: `${points}`,
        },
      });
    });
    if (shared.length > 0) {
      summaries.push({
        key: "message.boggleShared",
        opts: { words: shared.join(", ") },
      });
    }
    return announce(s, ...summaries, standings(s));
  };

  /** Ends the game once time runs out, ignoring the word entered late */
  const timer = enterRule({
    id: "boggleTimer",
    label: "rules.boggleTimer",
    handle: (s: State) => {
      if (endTime == null) {
        return s;
      }
      const remaining = endTime - clock();
      if (remaining <= 0) {
        return gameOver(
          isMultiplayer(s)
            ? announce(s, "message.timeUp")
            : addMessages(s, "message.timeUp"),
        );
      }
      return addMessages(s, {
        key: "message.timeLeft",
        opts: { time: formatTime(remaining) },
      });
    },
  });

  /** Traces the entered word on the board, copying its tiles into the play area */
  const trace = enterRule({
    id: "traceWord",
    label: "rules.traceWord",
    handle: (s: State, rawWord?: string) => {
      const word = rawWord?.toLowerCase() ?? "";
      const b = getTileSet(s, board.name);
      const p = getTileSet(s, playArea.name);
      if (b == null || p == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (word === "") {
        return s;
      }
      if (word.length < minLength) {
        return addValidationErrors(s, {
          label: { key: "invalid.tooShort", opts: { length: `${minLength}` } },
        });
      }
      const path = findPath(b, word);
      if (path == null) {
        return addValidationErrors(s, {
          label: { key: "invalid.notOnBoard", opts: { word } },
        });
      }
      path.forEach((boardIndex, i) => p.swapIn(b.tiles[boardIndex].clone(), i));
      return stage(s, p.name, ...path.map((_, i) => i));
    },
  });

  /** Only validate (and so submit) when a word was actually traced */
  const requireWord = validationRule({
    id: "requireWord",
    label: "rules.requireWord",
    handle: (s: State) =>
      (s.staged?.[playArea.name] ?? []).length > 0
        ? s
        : addValidationErrors(s, { label: "invalid.noWordFormed" }),
  });

  /** Each player can find each word once */
  const notFoundYet = validationRule({
    id: "noRepeats",
    label: "rules.noRepeats",
    handle: (s: State) => {
      const word = getTileSet(s, playArea.name)?.word() ?? "";
      return foundBy(s).includes(word)
        ? addValidationErrors(s, {
            label: {
              key: "invalid.playAreaHasDuplicateWord",
              opts: { duplicateWord: word },
            },
          })
        : s;
    },
  });

  const scoreWord = submissionRule({
    id: "boggleScore",
    label: "rules.boggleScore",
    handle: (s: State) => {
      const word = getTileSet(s, playArea.name)?.word() ?? "";
      const points = boggleWordScore(word.length);
      s = setVar(s, foundKey(s), [...foundBy(s), word]);
      return addMessages(addScore(s, points), {
        key: "message.found",
        opts: { word, points: `${points}` },
      });
    },
  });

  return {
    game: "boggle",
    tileSets: [board, playArea],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    players,
    turn: players ? 0 : undefined,
    simultaneous: players != null || undefined,
    endsAt: endTime ?? undefined,
    rules: [
      // on enter
      timer,
      trace,
      VALIDATE_ON_ENTER,

      // on validate
      requireWord,
      realWord([playArea.name]),
      notFoundYet,
      SUBMIT_IF_VALIDATED,

      // on submit
      scoreWord,
      clear([playArea.name]),

      // commands
      commandRule("words")({
        id: "listWords",
        label: "rules.listWords",
        handle: (s: State) =>
          addMessages(s, {
            key: "message.foundWords",
            opts: {
              count: `${foundBy(s).length}`,
              words: [...foundBy(s)].sort().join(", ") || "none yet",
            },
          }),
      }),
      commandRule("end")({
        id: "end",
        label: "rules.end",
        handle: gameOver,
      }),
    ],
  };
}
