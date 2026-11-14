import { submissionRule } from "../events";
import { TileSet } from "../../TileSet";
import { Rule, State } from "../../types";
import { addMessages, getTileSet, TileSetIdentifier } from "../utils";
import { addScore } from "../turns";
import { runsFormedBy, spell } from "./coords";

/** Premium square kinds, stored as the first color of board cells */
export const PREMIUM = {
  doubleLetter: 1,
  tripleLetter: 2,
  doubleWord: 3,
  tripleWord: 4,
} as const;

function scoreRun(board: TileSet, run: number[], staged: Set<number>) {
  let letters = 0;
  let wordMultiplier = 1;
  for (const i of run) {
    const tile = board.tiles[i];
    let letterScore = tile.score;
    if (staged.has(i)) {
      // premiums only count the turn a tile is placed on them
      switch (tile.colors[0]) {
        case PREMIUM.doubleLetter:
          letterScore *= 2;
          break;
        case PREMIUM.tripleLetter:
          letterScore *= 3;
          break;
        case PREMIUM.doubleWord:
          wordMultiplier *= 2;
          break;
        case PREMIUM.tripleWord:
          wordMultiplier *= 3;
          break;
      }
    }
    letters += letterScore;
  }
  return letters * wordMultiplier;
}

export type ScoreOpts = {
  /** Number of tiles that must be placed in one turn to earn the bonus */
  bingoSize: number;
  bingoBonus: number;
};

/** Scores the words formed by newly placed tiles on a board, scrabble style */
export function scorePlacement(
  board: TileSet,
  placed: number[],
  opts: ScoreOpts,
): { points: number; words: string[]; bingo: boolean } {
  const staged = new Set(placed);
  const runs = runsFormedBy(board, placed);
  let points = 0;
  for (const run of runs) {
    points += scoreRun(board, run, staged);
  }
  const bingo = placed.length >= opts.bingoSize;
  if (bingo) {
    points += opts.bingoBonus;
  }
  return { points, words: runs.map((r) => spell(board, r)), bingo };
}

/**
 * Scores every word formed by the tiles staged on the board, scrabble style:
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
