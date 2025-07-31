import { submissionRule } from "../events";
import { TileSet, Tile } from "../../TileSet";
import { Label, Rule, RuleEvent, State } from "../../types";
import { addValidationErrors } from "../utils";

export function requirePredicate<Id extends string>(
  id: Id,
  label: Label,
  getPlayAreas: (state: State) => TileSet[],
  predicate: (tiles: Tile[]) => boolean
): Rule<"submit", `required.${Id}`> {
  return submissionRule({
    id: `required.${id}`,
    label,
    handle: (state: State) => {
      for (const area of getPlayAreas(state)) {
        if (!predicate(area.tiles)) {
          return addValidationErrors(state, {
            label: {
              key: `invalid.required.${id}`,
              opts:
                typeof label === "string"
                  ? { labelKey: label }
                  : { ...label.opts, labelKey: label.key },
            },
            invalidSectionIds: [area.id],
          });
        }
      }
      return state;
    },
  });
}
