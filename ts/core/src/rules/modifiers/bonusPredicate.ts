import { submissionRule } from "../events";
import { TileSet, Tile } from "../../TileSet";
import { Label, Rule, State } from "../../types";

export function bonusPredicate<Id extends string>(
  id: Id,
  label: Label,
  amount: number,
  getPlayAreas: (state: State) => TileSet[],
  predicate: (tiles: Tile[]) => boolean,
): Rule<"submit", `bonus.${Id}`> {
  return submissionRule({
    id: `bonus.${id}`,
    label,
    handle: (state: State) => {
      for (const area of getPlayAreas(state)) {
        if (predicate(area.tiles)) {
          state.score = state.score.addToBase(amount);
        }
      }
      return state;
    },
  });
}
