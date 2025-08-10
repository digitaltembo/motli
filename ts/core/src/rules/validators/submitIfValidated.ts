import { State } from "../../types";
import { validationRule } from "../events";
import { evaluateEvent } from "../utils";

export const SUBMIT_IF_VALIDATED = validationRule({
  id: "submitIfValidated",
  label: "rules.submitIfValidated",
  handle: (state: State) => {
    if (state.invalidities.length > 0) {
      // its invalid, don't bother submitting
      return state;
    }

    return evaluateEvent(state, "submit");
  },
});
