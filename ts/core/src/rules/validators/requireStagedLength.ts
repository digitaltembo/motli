import { validationRule } from "../events";
import { Rule, State } from "../../types";
import { addValidationErrors, getTileSet, TileSetIdentifier } from "../utils";

/** Exactly `length` tiles must have been placed into the tile set this command */
export function requireStagedLength(
  tileSetId: TileSetIdentifier,
  length: number,
): Rule<"validate", "requireStagedLength"> {
  return validationRule({
    id: "requireStagedLength",
    label: "rules.requireStagedLength",
    handle: (s: State) => {
      const set = getTileSet(s, tileSetId);
      if (set == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if ((s.staged?.[set.name] ?? []).length !== length) {
        return addValidationErrors(s, {
          label: { key: "invalid.wrongLength", opts: { length: `${length}` } },
          invalidSectionIds: [set.id],
        });
      }
      return s;
    },
  });
}
