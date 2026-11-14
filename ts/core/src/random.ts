/** A source of random numbers in [0, 1), like Math.random */
export type Random = () => number;

let current: Random = Math.random;

/**
 * Random number used by all of motli's randomness (drawing tiles, shuffling, picking
 * puzzles), so that games can be made reproducible with a seeded source
 */
export function random(): number {
  return current();
}

/**
 * Runs the function with the given random source, restoring the previous one afterwards.
 * The function must be synchronous, since the source is swapped globally while it runs
 */
export function withRandom<T>(source: Random, run: () => T): T {
  const previous = current;
  current = source;
  try {
    return run();
  } finally {
    current = previous;
  }
}

/** A deterministic random source (mulberry32): the same seed always gives the same numbers */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random 32 bit seed */
export function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}
