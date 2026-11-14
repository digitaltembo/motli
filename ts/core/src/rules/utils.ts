import { TileSet } from "../TileSet";
import { Invalidity, Label, Move, State } from "../types";

export function applyMove(currentState: State, move: Move): State {
  if (Array.isArray(move)) {
    for (const subMove of move) {
      currentState = applyMove(currentState, subMove);
    }
    return currentState;
  }
  const { destination, action } = move;
  const destTileSet = currentState.tileSets.find(
    ({ name }) => destination.tileSetName === name,
  );
  if (destTileSet == null) {
    return addValidationErrors(currentState, {
      label: "invalid.invalidTileSet",
    });
  }
  switch (action) {
    case "swap": {
      const { source } = move;
      const sourceTileSet = currentState.tileSets.find(
        ({ name }) => name === source.tileSetName,
      );
      if (sourceTileSet == null) {
        return addValidationErrors(currentState, {
          label: "invalid.invalidTileSet",
        });
      }
      sourceTileSet.swapWith(destTileSet, source.tile.id, destination.tile.id);
      return currentState;
    }
    case "duplicate":
      destTileSet.swapIn(move.source.tile.clone(), destination.index);
      return currentState;
    case "insert":
      destTileSet.swapIn(move.tile, destination.index);
      return currentState;
  }
}

export type TileSetIdentifier = string | ((s: State) => TileSet | undefined);

export function getTileSet(s: State, t: TileSetIdentifier) {
  if (typeof t === "string") {
    return s.tileSets.find(({ name }) => name === t);
  }
  return t(s);
}
export function getTileSets(s: State, ts: TileSetIdentifier[]) {
  return ts.flatMap((id) => {
    const tileSet = getTileSet(s, id);
    return tileSet ? [tileSet] : [];
  });
}

export function invertMove(move: Move): Move {
  if (Array.isArray(move)) {
    const invertedMoves: Move[] = [];
    for (const subMove of move.reverse()) {
      invertedMoves.push(invertMove(subMove));
    }
    return invertedMoves;
  }
  switch (move.action) {
    case "duplicate":
      return {
        action: "insert",
        tile: move.destination.tile,
        destination: { ...move.destination, tile: move.source.tile },
      };
    case "swap":
      return move;
    case "insert":
      return {
        action: "insert",
        tile: move.destination.tile,
        destination: move.destination,
      };
  }
}

export function addMoves(
  currentState: State,
  ...[firstMove, ...laterMoves]: Move[]
) {
  currentState.moves = [...(currentState.moves ?? []), firstMove];
  currentState = applyMove(currentState, firstMove);
  if (laterMoves.length > 0) {
    currentState = addMoves(currentState, laterMoves);
  }
  return currentState;
}

export function clearValidationErrors(state: State) {
  return { ...state, invalidities: [] };
}

export function addValidationErrors(
  state: State,
  ...invalidities: Invalidity[]
) {
  const currentInvalidities = state.invalidities;
  return { ...state, invalidities: [...currentInvalidities, ...invalidities] };
}

export function addMessages(state: State, ...messages: Label[]): State {
  return { ...state, messages: [...(state.messages ?? []), ...messages] };
}

/** Adds messages for every player (see State.announcements) */
export function announce(state: State, ...labels: Label[]): State {
  return {
    ...state,
    announcements: [...(state.announcements ?? []), ...labels],
  };
}

/** Value kept by the rules in the state (see State.vars), or the fallback if unset */
export function getVar<T>(state: State, key: string, fallback: T): T {
  return (state.vars?.[key] as T | undefined) ?? fallback;
}

/** Sets a value kept in the state; the value must not be mutated afterwards */
export function setVar<T>(state: State, key: string, value: T): State {
  return { ...state, vars: { ...state.vars, [key]: value } };
}

/** Records that the tiles at the provided indices of a tile set were placed during this command */
export function stage(state: State, tileSetName: string, ...indices: number[]) {
  const staged = { ...(state.staged ?? {}) };
  staged[tileSetName] = [...(staged[tileSetName] ?? []), ...indices];
  return { ...state, staged };
}

export function handledEvent(state: State, event: string) {
  return state.rules.some((r) => r.handledEvents.has(event));
}

/**
 * Runs every rule that handles the event, in order. Stops early once the state
 * becomes invalid (since later rules generally depend on earlier ones succeeding),
 * once the game ends, or once a rule offers the player choices instead of acting
 */
export function evaluateEvent(state: State, cmd: string, ...args: string[]) {
  for (const rule of state.rules) {
    if (
      state.invalidities.length > 0 ||
      state.over ||
      (state.choices?.length ?? 0) > 0
    ) {
      break;
    }
    if (rule.handledEvents.has(cmd)) {
      state = rule.handle(cmd, state, ...args);
    }
  }
  return state;
}

/** Copy of the state whose tile sets can be modified (or restored) without affecting the original */
export function snapshot(state: State): State {
  return {
    ...state,
    tileSets: state.tileSets.map((t) => {
      const clone = t.clone();
      clone.id = t.id;
      return clone;
    }),
  };
}

/**
 * Runs a command as a transaction: messages, invalidities and staged tiles are cleared,
 * the event is evaluated, and if the result is invalid the tile sets and score are rolled
 * back to how they were before the command (keeping the invalidities so they can be shown)
 */
export function runCommand(state: State, cmd: string, ...args: string[]) {
  const before = snapshot({
    ...state,
    invalidities: [],
    messages: [],
    announcements: [],
    staged: {},
    choices: undefined,
  });
  if (state.over) {
    return addValidationErrors(before, { label: "invalid.gameOver" });
  }
  const after = evaluateEvent(snapshot(before), cmd, ...args);
  if (after.invalidities.length > 0) {
    return { ...before, invalidities: after.invalidities };
  }
  if ((after.choices?.length ?? 0) > 0) {
    // nothing happens until the player picks one
    return {
      ...before,
      choices: after.choices,
      messages: after.messages,
      announcements: after.announcements,
    };
  }
  return after;
}
