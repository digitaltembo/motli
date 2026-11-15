/**
 * Computer players. A computer plays the way a person does, by typing a line of input
 * (e.g. "cat 8h", or "/swap qz"), so it can play on any surface, and online. Each way of
 * making a play (each make component) says how to find plays in its game, and the rest is
 * shared: every play found is tried on a copy of the game, with all of the game's rules,
 * and the best that's allowed is chosen. So a finder only needs to find plausible plays,
 * and checks it doesn't know about (e.g. a minimum length) are still kept
 */
import { random, Random, withRandom } from "../random";
import { handledEvent, runCommand } from "../rules/utils";
import { scoreOf } from "../rules/turns";
import { State } from "../types";

/** A play the computer could make */
export type Candidate = {
  /** What a player would type to make it */
  input: string;
  /**
   * How good the finder thinks it is, if it can tell (higher is better), e.g. the points a
   * gridwords placement scores. Without one, plays are ranked by the points they earn
   */
  value?: number;
};

/** Finds plays in a game, as it stands for whoever's turn it is */
export type MoveFinder = (s: State) => Iterable<Candidate>;

/** How a computer plays a game, from its components */
export type ComputerPlayer = {
  /** Finds plays, from the game's make component */
  plays?: MoveFinder;
  /**
   * What to do when no play is allowed, from the game's other commands (e.g. swapping
   * tiles, or passing), tried in order
   */
  otherwise: MoveFinder[];
};

export type ComputerOpts = {
  /**
   * How well to play, from 0 to 1: 1 always picks the best play found, and lower picks
   * from more of the good ones, at random
   */
  strength: number;
  /** For games played at once: which player the computer is playing for */
  player: number;
  /** Most plays to try out with the game's rules, so searching stays quick */
  tries: number;
  /**
   * Randomness for choosing, and for trying plays out (Math.random by default). Never the
   * game's own source: in games online, that's shared, and trying plays out mustn't use it
   */
  random: Random;
};

/** A play the computer chose */
export type ComputerPlay = {
  /** What to type to make it */
  input: string;
  /** Points it earns (when tried out: drawing tiles afterwards may differ) */
  points: number;
};

/** Splits a line of input into a command and its arguments, as the Repl does */
function parse(line: string): [string, string[]] {
  const args = line.trim().split(/\s+/);
  return args[0].startsWith("/")
    ? [args[0].substring(1), args.slice(1)]
    : ["enter", args];
}

/** Applies a line of input as the acting player, as typing it would */
export function playInput(s: State, line: string): State {
  const [cmd, args] = parse(line);
  if (!handledEvent(s, cmd)) {
    return {
      ...s,
      invalidities: [{ label: "invalid.unknownCommand" }],
    };
  }
  return runCommand(s, cmd, ...args);
}

/** Whether the input was allowed and did something (rather than offering choices) */
function succeeded(after: State) {
  return after.invalidities.length === 0 && !(after.choices?.length ?? 0);
}

/** The state as the player sees it: in games played at once, they're the one acting */
export function actingAs(s: State, player?: number): State {
  return s.simultaneous && player != null ? { ...s, turn: player } : s;
}

/** Whether the computer knows how to play the game */
export function canPlay(s: State) {
  return s.computer?.plays != null;
}

/**
 * The play the computer would make, or null if it can't do anything (e.g. the game's over,
 * or nothing it knows how to do is allowed)
 */
export function computerMove(
  state: State,
  opts: Partial<ComputerOpts> = {},
): ComputerPlay | null {
  return withRandom(opts.random ?? Math.random, () => choose(state, opts));
}

function choose(
  state: State,
  opts: Partial<ComputerOpts>,
): ComputerPlay | null {
  const { strength = 1, tries = 60 } = opts;
  const s = actingAs(state, opts.player);
  if (s.over || s.computer == null) {
    return null;
  }
  const before = scoreOf(s).value;
  const tryOut = (c: Candidate) => {
    const after = playInput(s, c.input);
    return succeeded(after)
      ? { input: c.input, points: scoreOf(after, s.turn).value - before }
      : null;
  };

  const found = [...(s.computer.plays?.(s) ?? [])];
  const valued = found.some((c) => c.value != null);
  if (valued) {
    // best first, as far as the finder can tell (a stable sort keeps its order for ties)
    found.sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  }
  // with strength, only the best (and any as good) need finding; otherwise a few to pick
  // between. Each is ranked by the finder's value, or failing that, the points it earns
  const wanted = valued ? Math.max(1, Math.ceil((1 - strength) * 10)) : tries;
  const allowed: (ComputerPlay & { rank: number })[] = [];
  const seen = new Set<string>();
  for (const c of found) {
    const enough =
      allowed.length >= wanted && !(valued && c.value === allowed[0].rank);
    if (enough || seen.size >= tries * 4) {
      break;
    }
    if (seen.has(c.input)) {
      continue;
    }
    seen.add(c.input);
    const play = tryOut(c);
    if (play) {
      allowed.push({
        ...play,
        rank: valued ? (c.value ?? -Infinity) : play.points,
      });
    }
  }
  if (allowed.length > 0) {
    allowed.sort((a, b) => b.rank - a.rank);
    // the best play, or with less strength, one of the better ones. Ties are broken at
    // random, so computers playing the same game (e.g. at once) don't all play alike
    const best = allowed.filter((a) => a.rank === allowed[0].rank).length;
    const from = Math.max(best, Math.floor((1 - strength) * allowed.length));
    const { input, points } = allowed[Math.floor(random() * from)];
    return { input, points };
  }

  for (const otherwise of s.computer.otherwise) {
    for (const c of otherwise(s)) {
      const play = tryOut(c);
      if (play) {
        return { input: play.input, points: play.points };
      }
    }
  }
  return null;
}
