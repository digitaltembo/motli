import { commandRule } from "../events";
import { State } from "../../types";
import { getTileSet, TileSetIdentifier } from "../utils";

/** /shuffle: randomly reorders the tiles in a tile set (e.g. a hand) */
export function shuffleTiles(tileSetId: TileSetIdentifier) {
  return commandRule("shuffle")({
    id: "shuffleTiles",
    label: "rules.shuffleTiles",
    handle: (s: State) => {
      getTileSet(s, tileSetId)?.shuffle();
      return s;
    },
  });
}
