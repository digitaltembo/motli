import { submissionRule } from "../events";
import { Rule, RuleEvent, Score, State } from "../../types";
import { addUncommittedState } from "../utils";

/** Score 1 point for each submission */
export const SUBMISSION_SCORE: Rule<"submit", "submissionScore"> =
  submissionRule({
    id: "submissionScore",
    label: "rules.submissionScore",
    handle: (state: State) => {
      return addUncommittedState(state, { score: state.score.addToBase(1) });
    },
  });
