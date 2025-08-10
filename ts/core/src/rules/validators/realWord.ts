import { validationRule } from "../events";
import { TileSet } from "../../TileSet";
import { Invalidity, Rule, State } from "../../types";
import { addValidationErrors, getTileSets, TileSetIdentifier } from "../utils";

function validateState(
  currentState: State,
  playAreas: TileSet[],
): Invalidity | undefined {
  const invalidPlayAreas = playAreas.flatMap((playArea) => {
    const word = playArea.toString();
    const valid = currentState.dictionaries.some((d) => d.contains(word));
    return valid ? [] : [playArea.id];
  });
  if (invalidPlayAreas.length) {
    return {
      label: "invalid.playAreaIsNotRealWord",
      invalidSectionIds: invalidPlayAreas,
    };
  }
  return undefined;
}

export function realWord(
  playAreaIds: TileSetIdentifier[],
): Rule<"validate", "realWord"> {
  return validationRule({
    id: "realWord",
    label: "rules.realWord",

    handle: (currentState: State) => {
      const playAreas = getTileSets(currentState, playAreaIds);
      const invalidWord = validateState(currentState, playAreas);
      if (invalidWord) {
        return addValidationErrors(currentState, invalidWord);
      }
      return currentState;
    },
  });
}
