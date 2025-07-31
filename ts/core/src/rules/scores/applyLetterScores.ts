import { SCORE_BY_LETTER, submissionRule } from "../events";
import { TileSet } from "../../TileSet";
import { Rule, State, RuleEvent } from "../../types";

/** Returns a RULE that submits the play areas, scoring them, and moves them to the provided discard pile */
export function applyLetterScores(
  getPlayAreas: (s: State) => TileSet[]
): Rule<"submit", "applyLetterScores"> {
  return submissionRule({
    id: "applyLetterScores",
    label: "rules.applyLetterScores",

    handle: (s: State) => {
      for (const area of getPlayAreas(s)) {
        for (let i = 1; i < area.length; i++) {
          for (const { handle } of s.rules) {
            const newScore = handle?.(
              SCORE_BY_LETTER,
              s,
              ...area.tiles.slice(0, i).map(({ id }) => id)
            );
            if (newScore) {
              s = newScore;
            }
          }
        }
      }
      return s;
    },
  });
}
