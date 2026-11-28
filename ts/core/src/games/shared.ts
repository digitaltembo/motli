import { randomSeed, seededRandom, withRandom } from "../random";
import { State } from "../types";
import { GameData } from "./builder";
import { resolveOptions } from "./definition";
import { checkDefinition, makeGame, puzzleSetter } from "./library";
import { GameDefinition, SetBy } from "./types";

/** Parameters set on a game's components, by component key (as MakeGameOpts.overrides) */
export type Overrides = Record<string, Record<string, unknown>>;

/**
 * Puzzles one player wrote for a game (e.g. a WordGuess word for each day), to share with
 * others: each is played for a time, one after another, from `from`. Everyone playing at
 * the same time gets exactly the same game, since the game's whole definition, settings and
 * a seed for the rest of its randomness are shared too
 */
export type SharedGame = {
  definition: GameDefinition;
  options: Record<string, number | boolean | string>;
  seed: number;
  /** When the first puzzle can be played, as an ISO time */
  from: string;
  /** How long each puzzle is played for before the next, e.g. 1d (see PERIODS) */
  every: string;
  /** The puzzles in order, as written (see SetBy) */
  puzzles: string[];
};

/** How long each puzzle can be played for */
export const PERIODS = ["1h", "1d", "1w"] as const;

/** A period like 6h, 1d or 2w: how many hours or days it is */
function period(every: string): { hours: number } | { days: number } {
  const m = /^(\d+)([hdw])$/.exec(every.trim());
  if (!m || Number(m[1]) < 1) {
    throw new Error(
      `How long each puzzle lasts should be a whole number of hours, days or weeks, e.g. 6h, 1d or 2w, not ${every}`,
    );
  }
  const n = Number(m[1]);
  return m[2] === "h" ? { hours: n } : { days: m[2] === "w" ? n * 7 : n };
}

/**
 * When the puzzle numbered `i` (from 0) starts. Days are counted on the calendar, so a
 * puzzle a day changes at the same time of day even when clocks change
 */
function periodStart(from: Date, every: string, i: number): Date {
  const p = period(every);
  if ("hours" in p) {
    return new Date(from.getTime() + i * p.hours * 3600e3);
  }
  const d = new Date(from);
  d.setDate(d.getDate() + i * p.days);
  return d;
}

/** The start of a day (YYYY-MM-DD), local time: where a day's puzzles usually start */
export function startOfDay(day: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const date = m && new Date(+m[1], +m[2] - 1, +m[3]);
  if (!date || date.getDate() !== +m[3]) {
    throw new Error(`A day should be written YYYY-MM-DD, not ${day}`);
  }
  return date;
}

/** The part of a game set by puzzles, if it can be */
function setter(def: GameDefinition, options: Record<string, unknown>) {
  const s = puzzleSetter(def, options);
  if (s == null) {
    throw new Error(`${def.name} has nothing for puzzles to set`);
  }
  return s;
}

/** The parameters a puzzle sets, as written */
function readPuzzle(setBy: SetBy, text: string) {
  return setBy.read(text.trim().toLowerCase());
}

/** Whether a game's puzzles take several lines, so are separated by blank lines */
const multiline = (setBy: SetBy) => setBy.kind === "words and grid";

/**
 * Puzzles as written for a game: one to a line, or, for puzzles of several lines, separated
 * by blank lines. Lines starting with # are left out
 */
export function splitPuzzles(
  def: GameDefinition,
  options: Record<string, unknown>,
  text: string,
): string[] {
  const lines = text
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("#"))
    .map((line) => line.trim());
  if (!multiline(setter(def, options).setBy)) {
    return lines.filter(Boolean);
  }
  return lines
    .join("\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Whether a game can be shared with puzzles: one played alone, with something to set */
export function canShare(
  def: GameDefinition,
  options?: Record<string, unknown>,
) {
  return def.players.min === 1 && puzzleSetter(def, options) != null;
}

/** How a game's puzzles are written, for asking players to write them */
export function puzzleKind(
  def: GameDefinition,
  options?: Record<string, unknown>,
): SetBy["kind"] | undefined {
  return puzzleSetter(def, options)?.setBy.kind;
}

/**
 * What's wrong with puzzles written for a game with some settings, one line for each that
 * has a problem (none if they're all fine). Each is made, to be sure it can be played
 */
export function checkPuzzles(
  def: GameDefinition,
  options: Record<string, unknown>,
  puzzles: string[],
  data: GameData,
): string[] {
  const { key, setBy, params } = setter(def, options);
  if (puzzles.length === 0) {
    return ["There are no puzzles"];
  }
  return puzzles.flatMap((text, i) => {
    const set = readPuzzle(setBy, text);
    const problem = (() => {
      if (!text.trim()) {
        return "is empty";
      }
      const wrong = setBy.check?.(set, params);
      if (wrong) {
        return wrong;
      }
      const unknown = (setBy.words?.(set) ?? []).filter(
        (w) => !data.dictionary.contains(w),
      );
      if (unknown.length) {
        return `${unknown.join(", ")} ${unknown.length === 1 ? "isn't a word" : "aren't words"} in the dictionary`;
      }
      try {
        makeGame(def, data, { options, overrides: { [key]: set } });
      } catch (e) {
        return (e as Error).message;
      }
      return undefined;
    })();
    // a puzzle of several lines is named by its first
    const name = text.trim().split("\n")[0];
    return problem ? [`Puzzle ${i + 1} (${name}): ${problem}`] : [];
  });
}

/**
 * Puzzles for a game with the settings chosen, to share: the first played from `from`
 * (now, by default), each for `every` (e.g. 1d). Blank lines are left out
 */
export function shareGame(
  definition: GameDefinition,
  options: Record<string, unknown>,
  puzzles: string[],
  opts: { from?: Date; every?: string; seed?: number } = {},
): SharedGame {
  if (definition.players.min > 1) {
    throw new Error(
      `${definition.name} can't be played alone, so can't be shared`,
    );
  }
  setter(definition, options);
  const every = opts.every ?? "1d";
  period(every);
  const written = puzzles.map((p) => p.trim()).filter(Boolean);
  if (written.length === 0) {
    throw new Error("There are no puzzles to share");
  }
  return {
    definition,
    options: resolveOptions(definition, options),
    seed: (opts.seed ?? randomSeed()) >>> 0,
    from: (opts.from ?? new Date()).toISOString(),
    every,
    puzzles: written,
  };
}

/** Which of a shared game's puzzles is played at a time, and when it starts and ends */
export function currentPuzzle(
  shared: Pick<SharedGame, "from" | "every" | "puzzles">,
  now = new Date(),
):
  | { status: "early"; from: Date }
  | { status: "over"; until: Date }
  | { status: "open"; index: number; from: Date; until: Date } {
  const from = new Date(shared.from);
  const start = (i: number) => periodStart(from, shared.every, i);
  const end = start(shared.puzzles.length);
  if (now < from) {
    return { status: "early", from };
  }
  if (now >= end) {
    return { status: "over", until: end };
  }
  // a guess from the average length, then corrected for days of 23 or 25 hours
  const span = (end.getTime() - from.getTime()) / shared.puzzles.length;
  let i = Math.min(
    shared.puzzles.length - 1,
    Math.floor((now.getTime() - from.getTime()) / span),
  );
  while (i > 0 && start(i) > now) i--;
  while (i < shared.puzzles.length - 1 && start(i + 1) <= now) i++;
  return { status: "open", index: i, from: start(i), until: start(i + 1) };
}

/**
 * Makes the puzzle of a shared game that's played now: `make` is run with the puzzle as
 * overrides and the shared seed, so it must make the game synchronously. Fails if there's
 * no puzzle to play yet, or any more
 */
export function makeShared(
  shared: SharedGame,
  make: (overrides: Overrides) => State,
  now = new Date(),
): State {
  const name = shared.definition.name;
  const current = currentPuzzle(shared, now);
  if (current.status === "early") {
    throw new Error(
      `The first of these ${name} puzzles can't be played until ${current.from.toLocaleString()}`,
    );
  }
  if (current.status === "over") {
    throw new Error(
      `The last of these ${name} puzzles could only be played until ${current.until.toLocaleString()}`,
    );
  }
  const { key, setBy } = setter(shared.definition, shared.options);
  const set = readPuzzle(setBy, shared.puzzles[current.index]);
  // each puzzle's own seed, so e.g. where words are hidden differs from one to the next
  const seed = (shared.seed + Math.imul(current.index, 0x9e3779b9)) >>> 0;
  const state = withRandom(seededRandom(seed), () => make({ [key]: set }));
  return {
    ...state,
    shared: {
      number: current.index + 1,
      of: shared.puzzles.length,
      from: current.from.toISOString(),
      until: current.until.toISOString(),
    },
  };
}

// the file: a header line, then the puzzles as JSON, xored with a key and base64 encoded, so
// that a glance (or a search) doesn't give the answers away. It's not encryption
const HEADER = "motli shared puzzles v1";
const KEY = new TextEncoder().encode("motli");

function xor(bytes: Uint8Array) {
  return bytes.map((b, i) => b ^ KEY[i % KEY.length]);
}

/** Shared puzzles as the text of a file to send to other players */
export function encodeSharedGame(shared: SharedGame): string {
  const bytes = xor(new TextEncoder().encode(JSON.stringify(shared)));
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  const lines = btoa(binary).match(/.{1,76}/g) ?? [];
  return `${HEADER}\n${lines.join("\n")}\n`;
}

const isMap = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v);

/** Reads a shared puzzles file, checking its game just as if it were read from YAML */
export function decodeSharedGame(text: string): SharedGame {
  const [header, ...rest] = text.trim().split(/\r?\n/);
  if (header?.trim() !== HEADER) {
    throw new Error("This isn't a motli shared puzzles file");
  }
  const damaged = () => new Error("This shared puzzles file is damaged");
  let raw: unknown;
  try {
    const binary = atob(rest.join("").replace(/\s/g, ""));
    const bytes = xor(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw damaged();
  }
  const g = (raw ?? {}) as Record<string, unknown>;
  if (
    !isMap(g.definition) ||
    !isMap(g.options) ||
    !Number.isInteger(g.seed) ||
    typeof g.from !== "string" ||
    Number.isNaN(Date.parse(g.from)) ||
    typeof g.every !== "string" ||
    !Array.isArray(g.puzzles) ||
    g.puzzles.length === 0 ||
    !g.puzzles.every((p) => typeof p === "string")
  ) {
    throw damaged();
  }
  const definition = checkDefinition(g.definition);
  const options = resolveOptions(definition, g.options);
  setter(definition, options);
  period(g.every);
  return {
    definition,
    options,
    seed: (g.seed as number) >>> 0,
    from: g.from,
    every: g.every,
    puzzles: g.puzzles as string[],
  };
}
