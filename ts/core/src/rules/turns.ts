import { submissionRule } from "./events";
import { TileSet } from "../TileSet";
import { Label, Player, Rule, Score, State } from "../types";
import { addMessages } from "./utils";

/**
 * Creates players from their names, or from a count (named "player 1", "player 2", ...)
 * @returns the players, or undefined for a single player game
 */
export function makePlayers(
  namesOrCount: string[] | number = [],
): Player[] | undefined {
  if (
    typeof namesOrCount === "number" &&
    !(Number.isInteger(namesOrCount) && namesOrCount >= 0)
  ) {
    throw new Error(`Invalid number of players: ${namesOrCount}`);
  }
  const names =
    typeof namesOrCount === "number"
      ? Array.from({ length: namesOrCount }).map((_, i) => `player ${i + 1}`)
      : namesOrCount;
  if (names.length < 2) {
    return undefined;
  }
  return names.map((name) => ({ name, score: new Score() }));
}

export function isMultiplayer(s: State) {
  return (s.players?.length ?? 0) > 1;
}

export function currentPlayer(s: State): Player | undefined {
  return s.players?.[s.turn ?? 0];
}

/** Score of the given player, or the whole game's score in single player games */
export function scoreOf(s: State, player = s.turn ?? 0): Score {
  return s.players?.[player]?.score ?? s.score;
}

/** Replaces the score of the given player (default: current), or of the game in single player */
export function setScore(s: State, score: Score, player = s.turn ?? 0): State {
  if (!s.players) {
    return { ...s, score };
  }
  return {
    ...s,
    players: s.players.map((p, i) => (i === player ? { ...p, score } : p)),
  };
}

/** Adds base points to the given player (default: current), or to the game in single player */
export function addScore(s: State, points: number, player = s.turn ?? 0) {
  return setScore(s, scoreOf(s, player).addToBase(points), player);
}

/** Passes the turn to the next player, announcing it */
export function advanceTurn(s: State): State {
  if (!isMultiplayer(s) || s.over) {
    return s;
  }
  const turn = ((s.turn ?? 0) + 1) % (s.players?.length ?? 1);
  return addMessages(
    { ...s, turn },
    { key: "message.turn", opts: { name: s.players?.[turn].name ?? "" } },
  );
}

/** Submission rule that passes the turn to the next player */
export const NEXT_TURN: Rule<"submit", "nextTurn"> = submissionRule({
  id: "nextTurn",
  label: "rules.nextTurn",
  handle: advanceTurn,
});

/**
 * Identifier for one tile set per player, named `<base>:<player index>`
 * (or just `<base>` in single player games), resolving to the current player's
 */
export function perPlayerName(base: string, player?: number) {
  return player == null ? base : `${base}:${player}`;
}
export function currentPlayers(base: string) {
  return (s: State): TileSet | undefined =>
    s.tileSets.find(
      (t) =>
        t.name === (isMultiplayer(s) ? perPlayerName(base, s.turn ?? 0) : base),
    );
}

/** Label announcing the final scores and the winner(s) */
export function standings(s: State): Label {
  const players = s.players ?? [];
  const best = Math.max(...players.map((p) => p.score.value));
  const winners = players.filter((p) => p.score.value === best);
  return {
    key: winners.length > 1 ? "message.standingsTie" : "message.standings",
    opts: {
      scores: [...players]
        .sort((a, b) => b.score.value - a.score.value)
        .map((p) => `${p.name} ${p.score.value}`)
        .join(", "),
      winner: winners.map((p) => p.name).join(" & "),
    },
  };
}

/** Ends the game, announcing the standings in multiplayer or the score in single player */
export function finishGame(s: State): State {
  return addMessages(
    { ...s, over: true },
    isMultiplayer(s)
      ? standings(s)
      : { key: "message.gameOver", opts: { score: `${s.score.value}` } },
  );
}
