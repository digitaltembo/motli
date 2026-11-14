import { validationRule } from "../events";
import { Rule, State } from "../../types";
import { addValidationErrors, getTileSet, TileSetIdentifier } from "../utils";

/** The word spelled in the tile set must be at least `length` letters long */
export function requireMinWordLength(
  tileSetId: TileSetIdentifier,
  length: number,
): Rule<"validate", "requireMinWordLength"> {
  return validationRule({
    id: "requireMinWordLength",
    label: "rules.requireMinWordLength",
    handle: (s: State) => {
      const set = getTileSet(s, tileSetId);
      if (set == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (set.word().length < length) {
        return addValidationErrors(s, {
          label: { key: "invalid.tooShort", opts: { length: `${length}` } },
          invalidSectionIds: [set.id],
        });
      }
      return s;
    },
  });
}

/** The word spelled in the tile set must contain the letter */
export function requireLetter(
  tileSetId: TileSetIdentifier,
  letter: string,
): Rule<"validate", "requireLetter"> {
  return validationRule({
    id: "requireLetter",
    label: "rules.requireLetter",
    handle: (s: State) => {
      const set = getTileSet(s, tileSetId);
      if (set == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (!set.word().includes(letter)) {
        return addValidationErrors(s, {
          label: { key: "invalid.missingLetter", opts: { letter } },
          invalidSectionIds: [set.id],
        });
      }
      return s;
    },
  });
}
