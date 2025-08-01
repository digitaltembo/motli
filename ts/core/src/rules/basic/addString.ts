import { enterRule } from "../events";
import { SearchOpts, TileSet } from "../../TileSet";
import { Rule, State } from "../../types";
import { addUncommittedState } from "../utils";

type Opts = {
  searchOpts: SearchOpts;
  duplicate: boolean;
};

export function addString<Id extends string>(
  id: Id,
  getDestination: (s: State) => TileSet,
  getSource: (s: State) => TileSet,
  opts?: Partial<Opts>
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
      const oldDestination = getDestination(s);
      const oldSource = getSource(s);
      const destination = oldDestination.clone();
      const source = oldSource.clone();

      const tilesToMove = source.search(content, opts?.searchOpts)[0];
      if (tilesToMove.length == 0) {
        throw new Error("Invalid move");
      }

      if (tilesToMove.length > source.tiles.length) {
        throw new Error("Not enough room");
      }
      if (opts?.duplicate) {
        tilesToMove.map((t) => destination.add(t.clone()));
      } else {
        tilesToMove.map(({ id }, idx) =>
          source.swapWith(destination, id, destination.tiles[idx].id)
        );
      }
      return addUncommittedState(s, {
        tileSets: [
          ...s.tileSets.filter(
            ({ id }) => id !== oldSource.id && id !== oldDestination.id
          ),
          source,
          destination,
        ],
      });
    },
  });
}
