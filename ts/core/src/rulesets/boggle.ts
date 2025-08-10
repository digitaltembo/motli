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
  const playArea = TileSet.empty("playArea", 16);
  playArea.dimensions = [16];
  playArea.display = { style: "playArea", underline: true };

  const hand = tiles.selectRandom("hand", 16);
  hand.dimensions = [4];
  hand.display = { style: "hand" };

  const initialState: State = {
    tileSets: [hand, playArea],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    rules: [
      // on enter
      addString("toPlayArea", hand.name, playArea.name, {
        duplicate: true,
        replaceEmpties: true,
      }),
      VALIDATE_ON_ENTER,

      // on validate
      realWord([playArea.name]),
      noRepeats([playArea.name]),
      SUBMIT_IF_VALIDATED,

      // on submit
      SUBMISSION_SCORE,
      reset([[playArea.name, hand.name]]),
    ],
  };
  return initialState;
}
