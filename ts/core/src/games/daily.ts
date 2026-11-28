import { seededRandom, withRandom } from "../random";
import { State } from "../types";
import { resolveOptions } from "./definition";
import { GameDefinition } from "./types";

/** A day, as YYYY-MM-DD in local time: when everyone's daily puzzles change */
export function dayOf(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 32 bit FNV-1a hash of some text */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The seed for a game's daily puzzle: from the game, the day and every setting (defaults
 * included), so the same game with other settings (e.g. WordGuess with 1 word or with 2)
 * has a puzzle of its own
 */
export function dailySeed(
  def: GameDefinition,
  options: Record<string, unknown> = {},
  day = dayOf(),
): number {
  const values = resolveOptions(def, options);
  const settings = Object.keys(values)
    .sort()
    .map((name) => `${name}=${values[name]}`);
  return hash([def.id, day, ...settings].join("\n"));
}

/**
 * Makes a game's daily puzzle: `make` is run with randomness seeded for the game, its
 * settings and the day, so it must make the game synchronously
 */
export function makeDaily(
  def: GameDefinition,
  options: Record<string, unknown>,
  make: () => State,
  day = dayOf(),
): State {
  if (!def.daily) {
    throw new Error(`${def.name} has no daily puzzle`);
  }
  const state = withRandom(seededRandom(dailySeed(def, options, day)), make);
  return { ...state, daily: day };
}
