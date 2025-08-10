import { State } from "../../types";
import { enterRule } from "../events";
import { evaluateEvent, potentialState } from "../utils";

export const VALIDATE_ON_ENTER = enterRule({
  id: "validateOnEnter",
  label: "rules.validateOnEnter",
  handle: (baseState: State) => {
    if (baseState.invalidities.length > 0) {
      // its already invalid, don't bother validating more
      return baseState;
    }
    return evaluateEvent(baseState, "validate");
  },
});
