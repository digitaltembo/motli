import { Dictionary, Score, State } from "../types";
import { noRepeats } from "../rules/validators/noRepeats";
import { realWord } from "../rules/validators/realWord";
import { reset } from "../rules/basic/reset";
import { SUBMISSION_SCORE } from "../rules/scores/submissionScore";
import { TileSet } from "../TileSet";
import { addString } from "../rules/basic/addString";

export function boggle(dictionary: Dictionary, tiles: TileSet): State {
  const playArea = TileSet.empty(16);
  playArea.dimensions = [16];
  playArea.display = { style: "playArea", underline: true };

  const board = tiles.selectRandom(16);
  board.dimensions = [4];
  board.display = { style: "board" };

  const initialState: State = {
    tileSets: [board, playArea],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    rules: [
      realWord(() => [playArea]),
      noRepeats(() => [playArea]),
      SUBMISSION_SCORE,
      reset(() => ({ [playArea.id]: board.id })),
      addString(
        "toPlayArea",
        () => playArea,
        () => board,
        { duplicate: true }
      ),
    ],
  };
  return initialState;
}
