/**
 * Plans for games where a single play isn't enough to judge by, searching a few plays
 * ahead (see computer.ts for how plays are chosen)
 */
import { State } from "../types";
import { getTileSet, TileSetIdentifier } from "../rules/utils";
import { Candidate, MoveFinder, playInput } from "./computer";

export type PlanOpts = {
  /** Most positions to look at */
  expansions: number;
  /** How many of the plays from each position to look further into */
  beam: number;
};

type Plan = {
  state: State;
  /** The first play of the plan */
  first?: string;
  /** Tiles still in the hand */
  left: number;
  depth: number;
};

/**
 * Plays that use up the whole hand (as in wordrush), then /draw. A best-first search
 * over the positions plays lead to, looking first at those with the fewest tiles left in
 * the hand (then the fewest plays to get there), so it finds plays that leave a hand that
 * can still be used up, rather than just the longest word. The first play of the best plan
 * found comes first, then the rest, longest first, in case it can't be played after all
 */
export function planToEmptyHand(
  s: State,
  hand: TileSetIdentifier,
  plays: MoveFinder,
  opts: Partial<PlanOpts> = {},
): Candidate[] {
  const { expansions = 25, beam = 4 } = opts;
  const left = (state: State) => getTileSet(state, hand)?.filledCount ?? 0;
  if (left(s) === 0) {
    return [{ input: "/draw", value: Infinity }];
  }
  const longest = (state: State) =>
    [...plays(state)].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const fromHere = longest(s);
  if (fromHere.length === 0) {
    return [];
  }
  const root: Plan = { state: s, left: left(s), depth: 0 };
  let best = root;
  const frontier: Plan[] = [root];
  for (let n = 0; n < expansions && frontier.length > 0; n++) {
    frontier.sort((a, b) => a.left - b.left || a.depth - b.depth);
    const plan = frontier.shift()!;
    if (plan.left === 0) {
      best = plan;
      break;
    }
    let tried = 0;
    for (const c of plan === root ? fromHere : longest(plan.state)) {
      if (tried >= beam) {
        break;
      }
      const state = playInput(plan.state, c.input);
      if (state.invalidities.length > 0 || state.choices?.length) {
        continue;
      }
      tried++;
      const next: Plan = {
        state,
        first: plan.first ?? c.input,
        left: left(state),
        depth: plan.depth + 1,
      };
      if (
        best === root ||
        next.left < best.left ||
        (next.left === best.left && next.depth < best.depth)
      ) {
        best = next;
      }
      frontier.push(next);
    }
  }
  return [
    ...(best.first ? [{ input: best.first, value: Infinity }] : []),
    ...fromHere,
  ];
}
