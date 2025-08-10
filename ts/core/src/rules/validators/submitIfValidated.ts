import { State } from "../../types";
import { validationRule } from "../events";
import { evaluateEvent, potentialState } from "../utils";

export const SUBMIT_IF_VALIDATED = validationRule({
  id: "submitIfValidated",
  label: "rules.submitIfValidated",
  handle: (baseState: State) => {
    const newState = {
      ...potentialState(baseState),
      previous: baseState.previous,
    };
    if (newState.invalidities.length > 0) {
      // its invalid, don't bother submitting
      return baseState;
    }

    return evaluateEvent(newState, "submit");
  },
});
