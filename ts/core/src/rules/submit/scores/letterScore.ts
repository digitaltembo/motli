import { scoreByLetterRule } from "../../events";
import { Tile } from "../../../TileSet";
import { Rule, State } from "../../../types";

/** Basic rule that adds base points equal to the score of a given letter */
export const LETTER_SCORE: Rule<"scoreByLetter", "letterScore"> =
  scoreByLetterRule({
    id: "letterScore",
    label: "rules.letterScore",

    handle: (state: State, tiles?: string | Tile[]) => {
      if (!Array.isArray(tiles)) {
        throw new Error("scoreByLetter event incorrectly thrown");
      }
      state.score = state.score.addToBase(tiles[tiles.length - 1].score);
      return state;
    },
  });
