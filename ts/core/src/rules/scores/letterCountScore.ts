import { scoreByLetterRule } from "../events";
import { Rule, RuleEvent, Score, State } from "../../types";
import { addUncommittedState } from "../utils";

/** Basic rule that adds 1 point for every letter used */
export const LETTER_COUNT_SCORE: Rule<"scoreByLetter", "letterCountScore"> =
  scoreByLetterRule({
    id: "letterCountScore",
    label: "rules.letterCountScore",

    handle: (state: State) => {
      return addUncommittedState(state, {
        score: state.score.addToBase(1),
      });
    },
  });
