import { enterRule } from "../events";
import { SearchOpts } from "../../TileSet";
import { Rule, State } from "../../types";
import {
  addMoves,
  addValidationErrors,
  getTileSet,
  TileSetIdentifier,
} from "../utils";

type Opts = {
  searchOpts: SearchOpts;
  duplicate: boolean;
  replaceEmpties: boolean;
};

export function addString<Id extends string>(
  id: Id,
  sourceId: TileSetIdentifier,
  destId: TileSetIdentifier,
  opts?: Partial<Opts>,
): Rule<"enter", `addString.${Id}`> {
  return enterRule({
    id: `addString.${id}`,
    label: {
      key: "rules.addString",
      opts: { id },
    },
    handle: (s: State, content: string) => {
      if (content == null) {
        throw new Error("Invalid string event thrown with content " + content);
      }
      const dest = getTileSet(s, destId);
      const source = getTileSet(s, sourceId);
      if (dest == null || source == null) {
        return addValidationErrors(s, {
          label: "invalid.invalidTileSet",
        });
      }

      const tilesToMove = source.search(content, opts?.searchOpts)[0];
      if (tilesToMove.length == 0) {
        return addValidationErrors(s, {
          label: "invalid.invalidString",
          invalidSectionIds: [source.id],
        });
      }

      if (tilesToMove.length > source.tiles.length && !opts?.duplicate) {
        return addValidationErrors(s, {
          label: "invalid.tooManyTiles",
          invalidSectionIds: [source.id],
        });
      }
      if (opts?.duplicate) {
        return addMoves(
          s,
          tilesToMove.map((t, idx) => ({
            action: "duplicate",
            source: {
              tileSetName: source.name,
              tile: t,
              index: source.tiles.findIndex(({ id }) => id === t.id),
            },
            destination: {
              tileSetName: dest.name,
              tile: dest.tiles[idx],
              index: idx,
            },
          })),
        );
      } else {
        return addMoves(
          s,
          tilesToMove.map((t, idx) => ({
            action: "swap",
            source: {
              tileSetName: source.name,
              tile: t,
              index: source.tiles.findIndex(({ id }) => id === t.id),
            },
            destination: {
              tileSetName: dest.name,
              tile: dest.tiles[idx],
              index: idx,
            },
          })),
        );
      }
    },
  });
}
