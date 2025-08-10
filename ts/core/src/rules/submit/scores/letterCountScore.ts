import { scoreByLetterRule } from "../../events";
import { Rule, State } from "../../../types";

/** Basic rule that adds 1 point for every letter used */
export const LETTER_COUNT_SCORE: Rule<"scoreByLetter", "letterCountScore"> =
  scoreByLetterRule({
    id: "letterCountScore",
    label: "rules.letterCountScore",

    handle: (state: State) => {
      state.score = state.score.addToBase(1);
      return state;
    },
  });
