import { submissionRule } from "../events";
import { TileSet } from "../../TileSet";
import { Rule, State } from "../../types";
import { addMessages, getTileSet, TileSetIdentifier } from "../utils";
import { addScore } from "../turns";
import { Line, runsFormedBy, spell } from "./coords";

/** Premium square kinds, stored as the first color of board cells */
export const PREMIUM = {
  doubleLetter: 1,
  tripleLetter: 2,
  doubleWord: 3,
  tripleWord: 4,
} as const;

function scoreRun(
  board: TileSet,
  run: number[],
  staged: Set<number>,
  bonuses: Record<number, Bonus>,
) {
  let letters = 0;
  let wordMultiplier = 1;
  for (const i of run) {
    const tile = board.tiles[i];
    let letterScore = tile.score;
    // bonuses only count the turn a tile is placed on them
    const bonus = staged.has(i) ? bonuses[tile.colors[0]] : undefined;
    if (bonus) {
      letterScore *= bonus.letter ?? 1;
      wordMultiplier *= bonus.word ?? 1;
    }
    letters += letterScore;
  }
  return letters * wordMultiplier;
}

export type ScoreOpts = {
  /** Number of tiles that must be placed in one turn to earn the bonus */
  bingoSize: number;
  bingoBonus: number;
  /** The lines words run along; the board's axes by default */
  lines?: Line[];
  /** What each kind of bonus cell does; PREMIUM's by default */
  bonuses?: Record<number, Bonus>;
};

/** What a bonus cell does to the tile placed on it, or to the words through it */
export type Bonus = { letter?: number; word?: number };

/** Standard premium squares */
export const STANDARD_BONUSES: Record<number, Bonus> = {
  [PREMIUM.doubleLetter]: { letter: 2 },
  [PREMIUM.tripleLetter]: { letter: 3 },
  [PREMIUM.doubleWord]: { word: 2 },
  [PREMIUM.tripleWord]: { word: 3 },
};

/** Scores the words formed by newly placed tiles on a board, gridwords style */
export function scorePlacement(
  board: TileSet,
  placed: number[],
  opts: ScoreOpts,
): { points: number; words: string[]; bingo: boolean } {
  const staged = new Set(placed);
  const runs = runsFormedBy(board, placed, opts.lines);
  let points = 0;
  for (const run of runs) {
    points += scoreRun(board, run, staged, opts.bonuses ?? STANDARD_BONUSES);
  }
  const bingo = placed.length >= opts.bingoSize;
  if (bingo) {
    points += opts.bingoBonus;
  }
  return { points, words: runs.map((r) => spell(board, r)), bingo };
}

/**
 * Scores every word formed by the tiles staged on the board, gridwords style:
 * letter scores, with premium squares applied only to newly placed tiles,
 * plus a bonus for using a full hand in one play
 */
export function scoreStagedWords(
  boardId: TileSetIdentifier,
  opts: ScoreOpts = { bingoSize: 7, bingoBonus: 50 },
): Rule<"submit", "scoreStagedWords"> {
  return submissionRule({
    id: "scoreStagedWords",
    label: "rules.scoreStagedWords",
    handle: (s: State) => {
      const board = getTileSet(s, boardId);
      if (board == null) {
        return s;
      }
      const { points, words, bingo } = scorePlacement(
        board,
        s.staged?.[board.name] ?? [],
        opts,
      );
      s = addScore(s, points);
      return addMessages(s, {
        key: bingo ? "message.playedBingo" : "message.played",
        opts: {
          words: words.join(", "),
          points: `${points}`,
        },
      });
    },
  });
}
