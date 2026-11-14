import { submissionRule } from "../events";
import { Tile } from "../../TileSet";
import { Rule, State } from "../../types";
import { getTileSet, TileSetIdentifier } from "../utils";

/** On submit, draws tiles from the bag until the hand holds `size` tiles (or the bag runs out) */
export function refillHand(
  handId: TileSetIdentifier,
  bagId: TileSetIdentifier,
  size: number,
): Rule<"submit", "refillHand"> {
  return submissionRule({
    id: "refillHand",
    label: "rules.refillHand",
    handle: (s: State) => {
      const hand = getTileSet(s, handId);
      const bag = getTileSet(s, bagId);
      if (hand == null || bag == null) {
        return s;
      }
      bag.drawInto(hand, Math.max(0, size - hand.filledCount));
      return s;
    },
  });
}

/**
 * Removes the first non-empty tile from the hand with the given letter, leaving an empty in its place
 * @returns the tile, or null if the letter isn't in the hand
 */
export function takeFromHand(
  s: State,
  handId: TileSetIdentifier,
  letter: string,
): Tile | null {
  const hand = getTileSet(s, handId);
  if (hand == null) {
    return null;
  }
  const index = hand.tiles.findIndex(
    (t) => !t.empty && t.values.includes(letter),
  );
  if (index < 0) {
    return null;
  }
  return hand.swapIn(Tile.empty(), index);
}
