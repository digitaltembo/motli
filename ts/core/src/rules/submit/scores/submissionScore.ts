import { submissionRule } from "../../events";
import { Rule, State } from "../../../types";

/** Score 1 point for each submission */
export const SUBMISSION_SCORE: Rule<"submit", "submissionScore"> =
  submissionRule({
    id: "submissionScore",
    label: "rules.submissionScore",
    handle: (state: State) => {
      state.score = state.score.addToBase(1);
      return state;
    },
  });
