import { enterRule } from "../events";
import { SearchOpts } from "../../TileSet";
import { Rule, State } from "../../types";
import {
  addMoves,
  addValidationErrors,
  getTileSet,
  stage,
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
    handle: (s: State, rawContent: string) => {
      const content = rawContent?.toLowerCase();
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
      if (tilesToMove == null || tilesToMove.length == 0) {
        return addValidationErrors(s, {
          label: { key: "invalid.invalidString", opts: { string: content } },
          invalidSectionIds: [source.id],
        });
      }

      // either start at the beginning of the destination, or the first empty spot
      const offset = opts?.replaceEmpties
        ? Math.max(
            0,
            dest.tiles.findIndex((t) => t.empty),
          )
        : 0;
      if (offset + tilesToMove.length > dest.tiles.length) {
        return addValidationErrors(s, {
          label: "invalid.tooManyTiles",
          invalidSectionIds: [dest.id],
        });
      }
      if (tilesToMove.length > source.tiles.length && !opts?.duplicate) {
        return addValidationErrors(s, {
          label: "invalid.tooManyTiles",
          invalidSectionIds: [source.id],
        });
      }

      const destIndices = tilesToMove.map((_, idx) => idx + offset);
      s = stage(s, dest.name, ...destIndices);
      return addMoves(
        s,
        tilesToMove.map((t, idx) => ({
          action: opts?.duplicate ? "duplicate" : "swap",
          source: {
            tileSetName: source.name,
            tile: t,
            index: source.tiles.findIndex(({ id }) => id === t.id),
          },
          destination: {
            tileSetName: dest.name,
            tile: dest.tiles[destIndices[idx]],
            index: destIndices[idx],
          },
        })),
      );
    },
  });
}
