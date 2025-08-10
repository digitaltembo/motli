import { validationRule } from "../events";
import { TileSet } from "../../TileSet";
import { Rule, State } from "../../types";
import { addValidationErrors, potentialState } from "../utils";

type RuleTrackingSubmissions = Rule<"validate", "noRepeats"> & {
  submittedWords: Set<string>;
};

export function noRepeats(
  getPlayAreas: (state: State) => TileSet[],
  allowDuplicatesInSingleSubmission?: boolean
) {
  const submittedWords = new Set<string>([]);

  return validationRule<"noRepeats", RuleTrackingSubmissions>({
    id: "noRepeats",
    label: {
      key: "rules.noRepeats",
    },
    submittedWords,
    handle: (state: State) => {
      const playAreas = getPlayAreas(potentialState(state));
      for (const area of playAreas) {
        const submittedWord = area.toString();
        if (submittedWords.has(submittedWord)) {
          return addValidationErrors(state, {
            label: {
              key: "invalid.playAreaHasDuplicateWord",
              opts: { duplicateWord: submittedWord },
            },
            invalidSectionIds: [area.id],
          });
        }
        if (!allowDuplicatesInSingleSubmission) {
          submittedWords.add(submittedWord);
        }
      }
      if (allowDuplicatesInSingleSubmission) {
        for (const area of playAreas) {
          submittedWords.add(area.toString());
        }
      }
      return state;
    },
  });
}
