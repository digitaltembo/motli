import { TileSet } from "../TileSet";
import { Invalidity, State } from "../types";

export function addUncommittedState(
  currentState: State,
  newPartial: Partial<State>
): State {
  const newState = currentState.uncommitted
    ? {
        ...currentState.uncommitted[currentState.uncommitted.length - 1],
        ...newPartial,
      }
    : { ...currentState, ...newPartial };
  return {
    ...currentState,
    uncommitted: currentState.uncommitted
      ? [...currentState.uncommitted, newState]
      : [newState],
  };
}

export function getLetterboxById(
  state: State,
  letterboxId: string
): TileSet | undefined {
  return state.tileSets.find(({ id }) => letterboxId === id);
}
export function clearValidationErrors(state: State) {
  return { ...state, invalidities: [] };
}

export function addValidationErrors(
  state: State,
  ...invalidities: Invalidity[]
) {
  const currentInvalidities = potentialState(state).invalidities;
  return { ...state, invalidities: [...currentInvalidities, ...invalidities] };
}

export function potentialState(state: State) {
  if (state.uncommitted) {
    return state.uncommitted[state.uncommitted.length - 1];
  }
  return state;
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
