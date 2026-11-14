/** A clock, in milliseconds, like Date.now */
export type Clock = () => number;

let current: Clock = Date.now;

/**
 * The time, used by timed games, so that every copy of a networked game can share a clock
 * (the time each play was made, by the relay) and agree on when time runs out
 */
export function now(): number {
  return current();
}

/** Runs the synchronous function with the given clock, restoring the previous one afterwards */
export function withClock<T>(clock: Clock, run: () => T): T {
  const previous = current;
  current = clock;
  try {
    return run();
  } finally {
    current = previous;
  }
}
