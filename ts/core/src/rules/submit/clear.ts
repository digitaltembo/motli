import { submissionRule } from "../events";
import { Tile } from "../../TileSet";
import { Rule, State } from "../../types";
import { getTileSets, TileSetIdentifier } from "../utils";

/**
 * Rule that, on submit, replaces every tile in the provided tile sets with an empty tile.
 * Useful for play areas filled with duplicated tiles (e.g. wordsnake), where there is nowhere
 * to return the tiles to
 */
export function clear(
  tileSetIds: TileSetIdentifier[],
): Rule<"submit", "clear"> {
  return submissionRule({
    id: "clear",
    label: "rules.clear",
    handle: (s: State) => {
      for (const set of getTileSets(s, tileSetIds)) {
        set.tiles = set.tiles.map(() => Tile.empty());
      }
      return s;
    },
  });
}
