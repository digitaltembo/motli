import { validationRule } from "../events";
import { Rule, State } from "../../types";
import { addValidationErrors, getTileSets, TileSetIdentifier } from "../utils";

type RuleTrackingSubmissions = Rule<"validate", "noRepeats"> & {
  submittedWords: Set<string>;
};

export function noRepeats(
  playAreaIds: TileSetIdentifier[],
  allowDuplicatesInSingleSubmission?: boolean,
) {
  const submittedWords = new Set<string>([]);

  return validationRule<"noRepeats", RuleTrackingSubmissions>({
    id: "noRepeats",
    label: {
      key: "rules.noRepeats",
    },
    submittedWords,
    handle: (state: State) => {
      const playAreas = getTileSets(state, playAreaIds);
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
