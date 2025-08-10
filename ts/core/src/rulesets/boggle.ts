import { Dictionary, Score, State } from "../types";
import { noRepeats } from "../rules/validators/noRepeats";
import { realWord } from "../rules/validators/realWord";
import { reset } from "../rules/submit/reset";
import { SUBMISSION_SCORE } from "../rules/submit/scores/submissionScore";
import { TileSet } from "../TileSet";
import { addString } from "../rules/enter/addString";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";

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
      // on enter
      addString(
        "toPlayArea",
        (s) =>
          s.tileSets.find(
            ({ display }) => display?.style === "board"
          ) as TileSet,
        (s) =>
          s.tileSets.find(
            ({ display }) => display?.style === "playArea"
          ) as TileSet,
        { duplicate: true, replaceEmpties: true }
      ),
      VALIDATE_ON_ENTER,

      // on validate
      realWord(() => [playArea]),
      noRepeats(() => [playArea]),
      SUBMIT_IF_VALIDATED,

      // on submit
      SUBMISSION_SCORE,
      reset(() => ({ [playArea.id]: board.id })),
    ],
  };
  return initialState;
}
