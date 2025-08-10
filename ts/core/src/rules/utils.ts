import { TileSet } from "../TileSet";
import { Invalidity, Move, State } from "../types";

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

export function handledEvent(state: State, event: string) {
  return state.rules.some((r) => r.handledEvents.has(event));
}
export function evaluateEvent(state: State, cmd: string, ...args: string[]) {
  for (const rule of state.rules) {
    if (rule.handledEvents.has(cmd)) {
      state = rule.handle(cmd, state, ...args);
    }
  }
  return state;
}
