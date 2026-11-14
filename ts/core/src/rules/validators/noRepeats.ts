import { validationRule } from "../events";
import { State } from "../../types";
import {
  addValidationErrors,
  getTileSets,
  getVar,
  setVar,
  TileSetIdentifier,
} from "../utils";

/**
 * Rejects words that were already submitted. Submitted words are kept in the state (under
 * `key`), so rejected or rolled back commands don't count
 */
export function noRepeats(
  playAreaIds: TileSetIdentifier[],
  allowDuplicatesInSingleSubmission?: boolean,
  key = "submittedWords",
) {
  return validationRule<"noRepeats">({
    id: "noRepeats",
    label: {
      key: "rules.noRepeats",
    },
    handle: (state: State) => {
      const submitted = new Set(getVar<string[]>(state, key, []));
      const playAreas = getTileSets(state, playAreaIds);
      const words: string[] = [];
      for (const area of playAreas) {
        const submittedWord = area.word();
        const seen =
          submitted.has(submittedWord) ||
          (!allowDuplicatesInSingleSubmission && words.includes(submittedWord));
        if (seen) {
          return addValidationErrors(state, {
            label: {
              key: "invalid.playAreaHasDuplicateWord",
              opts: { duplicateWord: submittedWord },
            },
            invalidSectionIds: [area.id],
          });
        }
        words.push(submittedWord);
      }
      return setVar(state, key, [...submitted, ...words]);
    },
  });
}
