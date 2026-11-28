import { load } from "js-yaml";
import {
  Component,
  ComponentParams,
  Components,
  GAME_SCHEMA_VERSION,
  GameDefinition,
  OptionSpec,
  ParamSpec,
} from "./types";

function fail(source: string, message: string): never {
  throw new Error(`${source}: ${message}`);
}

const isMap = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v);

/** Checks a map has only the keys expected, naming any other */
function onlyKeys(
  source: string,
  where: string,
  value: Record<string, unknown>,
  keys: string[],
) {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      fail(
        source,
        `unknown setting "${where ? `${where}.` : ""}${key}" (expected ${keys.join(", ")})`,
      );
    }
  }
}

/** A map of components by key: `key: {params}`, or just `key:` for the defaults */
function components(source: string, where: string, value: unknown): Components {
  if (value == null) {
    return {};
  }
  if (!isMap(value)) {
    fail(source, `${where} should be a map of components by name`);
  }
  const out: Components = {};
  for (const [key, params] of Object.entries(value)) {
    if (params != null && !isMap(params)) {
      fail(
        source,
        `${where}.${key} should be a map of parameters (or nothing, for the defaults)`,
      );
    }
    out[key] = (params ?? {}) as ComponentParams;
  }
  return out;
}

function section(source: string, where: string, value: unknown) {
  if (value != null && !isMap(value)) {
    fail(source, `${where} should be a map`);
  }
  return (value ?? {}) as Record<string, unknown>;
}

/**
 * Reads a game definition from YAML, checking its shape (but not yet its components). Every
 * game is defined completely in its own file
 */
export function parseDefinition(text: string, source = "game"): GameDefinition {
  let raw: unknown;
  try {
    raw = load(text);
  } catch (e) {
    fail(source, `isn't valid YAML: ${(e as Error).message}`);
  }
  if (!isMap(raw)) {
    fail(source, "should be a map of settings, starting with id and name");
  }
  return readDefinition(raw, source);
}

/** Checks a definition's shape, whether read from YAML or received from another player */
export function readDefinition(
  raw: Record<string, unknown>,
  source = "game",
): GameDefinition {
  onlyKeys(source, "", raw, [
    "schema",
    "id",
    "name",
    "description",
    "players",
    "options",
    "table",
    "turns",
    "turn",
    "anytime",
    "end",
    "instructions",
    "notes",
    "daily",
  ]);
  const named = typeof raw.id === "string" ? raw.id : source;
  if (raw.schema == null) {
    fail(
      named,
      `needs the version of the game file format it's written in: schema: ${GAME_SCHEMA_VERSION}`,
    );
  }
  if (!Number.isInteger(raw.schema) || (raw.schema as number) < 1) {
    fail(
      named,
      `schema should be a version number, like ${GAME_SCHEMA_VERSION}`,
    );
  }
  if (raw.schema !== GAME_SCHEMA_VERSION) {
    fail(
      named,
      (raw.schema as number) > GAME_SCHEMA_VERSION
        ? `is written in version ${raw.schema} of the game file format, newer than this version of motli reads (${GAME_SCHEMA_VERSION}); update motli to play it`
        : `is written in version ${raw.schema} of the game file format, which this version of motli no longer reads (it reads ${GAME_SCHEMA_VERSION})`,
    );
  }
  if (typeof raw.id !== "string" || !/^[a-z0-9-]+$/.test(raw.id)) {
    fail(source, "needs an id of lowercase letters, digits and dashes");
  }
  source = raw.id;
  for (const key of ["name", "description"]) {
    if (typeof raw[key] !== "string" || !raw[key]) {
      fail(source, `needs a ${key}`);
    }
  }
  if (raw.daily != null && typeof raw.daily !== "boolean") {
    fail(source, "daily should be true or false");
  }
  for (const key of ["instructions", "notes"]) {
    if (raw[key] != null && typeof raw[key] !== "string") {
      fail(source, `${key} should be text`);
    }
  }

  const p = section(source, "players", raw.players);
  onlyKeys(source, "players", p, ["min", "max"]);
  const count = (v: unknown, fallback: number) => {
    if (v == null) return fallback;
    if (!(Number.isInteger(v) && (v as number) >= 1)) {
      fail(
        source,
        "players.min and players.max should be whole numbers, 1 or more",
      );
    }
    return v as number;
  };
  const players = { min: count(p.min, 1), max: count(p.max, 1) };
  if (players.min > players.max) {
    fail(source, "players.min is more than players.max");
  }

  const turns = section(source, "turns", raw.turns);
  onlyKeys(source, "turns", turns, ["order", "start"]);
  const order = turns.order ?? "rotate";
  if (order !== "rotate" && order !== "together") {
    fail(
      source,
      "turns.order should be rotate (taking turns) or together (all at once)",
    );
  }

  const turn = section(source, "turn", raw.turn);
  onlyKeys(source, "turn", turn, ["play", "instead"]);
  const play = section(source, "turn.play", turn.play);
  onlyKeys(source, "turn.play", play, [
    "make",
    "check",
    "score",
    "then",
    "commit",
  ]);
  const make = components(source, "turn.play.make", play.make);
  if (Object.keys(make).length !== 1) {
    fail(
      source,
      "turn.play.make should name the one component that makes a play (e.g. place, trace, spell)",
    );
  }

  const options = section(source, "options", raw.options);
  for (const [name, spec] of Object.entries(options)) {
    checkOption(source, name, spec, options);
  }

  return {
    schema: GAME_SCHEMA_VERSION,
    id: raw.id,
    name: raw.name as string,
    description: raw.description as string,
    players,
    options: options as Record<string, OptionSpec>,
    table: components(source, "table", raw.table),
    turns: {
      order,
      start: components(source, "turns.start", turns.start),
    },
    turn: {
      play: {
        make,
        check: components(source, "turn.play.check", play.check),
        score: components(source, "turn.play.score", play.score),
        then: components(source, "turn.play.then", play.then),
        commit: components(source, "turn.play.commit", play.commit),
      },
      instead: components(source, "turn.instead", turn.instead),
    },
    anytime: components(source, "anytime", raw.anytime),
    end: components(source, "end", raw.end),
    instructions: raw.instructions as string | undefined,
    notes: raw.notes as string | undefined,
    ...(raw.daily ? { daily: true } : {}),
  };
}

function checkOption(
  source: string,
  name: string,
  spec: unknown,
  options: Record<string, unknown>,
) {
  if (!isMap(spec) || spec.default == null || typeof spec.label !== "string") {
    fail(source, `option ${name} needs a label and a default`);
  }
  onlyKeys(source, `options.${name}`, spec, [
    "label",
    "description",
    "default",
    "min",
    "max",
    "step",
    "choices",
    "default-for",
  ]);
  const type = typeof spec.default;
  if (!["number", "boolean", "string"].includes(type)) {
    fail(
      source,
      `option ${name}'s default should be a number, true/false or text`,
    );
  }
  const by = spec["default-for"];
  if (by != null) {
    const where = `options.${name}.default-for`;
    if (!isMap(by)) {
      fail(
        source,
        `${where} should map other options to defaults by their values, e.g. dimensions: { 3+: 5 }`,
      );
    }
    for (const [other, values] of Object.entries(by)) {
      const otherSpec = options[other];
      if (other === name || !isMap(otherSpec)) {
        fail(source, `${where}: ${other} isn't another of the options`);
      }
      if (otherSpec["default-for"] != null) {
        fail(
          source,
          `${where}: ${other}'s own default depends on another option, so ${name}'s can't depend on it`,
        );
      }
      if (!isMap(values)) {
        fail(
          source,
          `${where}.${other} should map values of ${other} to defaults for ${name}, e.g. { 3+: 5 }`,
        );
      }
      for (const [value, value_default] of Object.entries(values)) {
        if (
          typeof otherSpec.default === "number" &&
          countRange(value) == null
        ) {
          fail(
            source,
            `${where}.${other}: ${value} should be a number or a range (e.g. 3-5, or 3+)`,
          );
        }
        if (typeof value_default !== type) {
          fail(
            source,
            `${where}.${other}.${value} should be ${type === "number" ? "a number" : type === "boolean" ? "true or false" : "text"}, like ${name}'s default`,
          );
        }
      }
    }
  }
  if (spec.choices != null) {
    if (!Array.isArray(spec.choices) || !spec.choices.includes(spec.default)) {
      fail(
        source,
        `option ${name}'s choices should be a list including its default`,
      );
    }
  }
}

/** The numbers a range like 3, 3-5 or 3+ covers, or undefined if it isn't one */
export function countRange(range: string): [number, number] | undefined {
  const m = /^(\d+)(?:-(\d+)|(\+))?$/.exec(range.trim());
  if (!m) {
    return undefined;
  }
  return [+m[1], m[3] ? Infinity : m[2] ? +m[2] : +m[1]];
}

/**
 * Every option's value: the one chosen, or its default, which can depend on other options'
 * values (default-for). Values aren't checked
 */
export function optionValues(
  def: Pick<GameDefinition, "options">,
  chosen: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(def.options)) {
    out[name] = chosen[name] ?? spec.default;
  }
  for (const [name, spec] of Object.entries(def.options)) {
    if (chosen[name] != null) {
      continue;
    }
    for (const [other, values] of Object.entries(spec["default-for"] ?? {})) {
      const value = out[other];
      const n = typeof value === "string" ? Number(value) : value;
      const found = Object.entries(values).find(([key]) => {
        const range = countRange(key);
        return range && typeof n === "number"
          ? n >= range[0] && n <= range[1]
          : key === `${value}`;
      });
      if (found) {
        out[name] = found[1];
        break;
      }
    }
  }
  return out;
}

/** The chosen settings, checked, with defaults for any not chosen */
export function resolveOptions(
  def: GameDefinition,
  chosen: Record<string, unknown> = {},
): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  for (const name of Object.keys(chosen)) {
    if (!(name in def.options)) {
      throw new Error(
        `${def.name} has no setting "${name}"${
          Object.keys(def.options).length
            ? ` (its settings are ${Object.keys(def.options).join(", ")})`
            : ""
        }`,
      );
    }
  }
  const values = optionValues(def, chosen);
  for (const [name, spec] of Object.entries(def.options)) {
    out[name] = coerceOption(name, spec, values[name]);
  }
  return out;
}

function coerceOption(name: string, spec: OptionSpec, value: unknown) {
  const type = typeof spec.default;
  if (type === "number") {
    const n = typeof value === "string" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n)) {
      throw new Error(`${name} should be a number, got ${value}`);
    }
    if (
      (spec.min != null && n < spec.min) ||
      (spec.max != null && n > spec.max)
    ) {
      throw new Error(
        `${name} should be from ${spec.min ?? "-∞"} to ${spec.max ?? "∞"}, got ${n}`,
      );
    }
    return n;
  }
  if (type === "boolean") {
    if (typeof value === "boolean") return value;
    if (value === "true" || value === "yes") return true;
    if (value === "false" || value === "no") return false;
    throw new Error(`${name} should be true or false, got ${value}`);
  }
  const s = `${value}`;
  if (spec.choices && !spec.choices.includes(s)) {
    throw new Error(
      `${name} should be one of ${spec.choices.join(", ")}, got ${s}`,
    );
  }
  return s;
}

/** Replaces `$name` with the setting's value, anywhere in the parameters */
function substitute(
  value: unknown,
  options: Record<string, unknown>,
  where: string,
): unknown {
  if (typeof value === "string" && /^\$[a-z][\w-]*$/i.test(value)) {
    const name = value.substring(1);
    if (!(name in options)) {
      throw new Error(`${where} uses $${name}, which isn't one of the options`);
    }
    return options[name];
  }
  if (Array.isArray(value)) {
    return value.map((v) => substitute(v, options, where));
  }
  if (isMap(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, substitute(v, options, where)]),
    );
  }
  return value;
}

/**
 * A component's parameters with the settings filled in and defaults added, checked against
 * what the component takes. Parameter names are written in YAML with dashes (e.g.
 * min-length) and given to components in camel case (minLength)
 */
export function resolveParams(
  component: Component,
  params: ComponentParams,
  options: Record<string, unknown>,
  where: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const given = substitute(
    Object.fromEntries(Object.entries(params).filter(([k]) => k !== "use")),
    options,
    where,
  ) as Record<string, unknown>;
  const specs = component.params as Record<string, ParamSpec>;
  for (const key of Object.keys(given)) {
    if (!(camel(key) in specs)) {
      throw new Error(
        `${where}: ${component.name} has no parameter "${key}"${
          Object.keys(specs).length
            ? ` (it takes ${Object.keys(specs).map(dashed).join(", ")})`
            : ""
        }`,
      );
    }
  }
  for (const [name, spec] of Object.entries(specs)) {
    // null is given explicitly, meaning none
    const value =
      dashed(name) in given
        ? given[dashed(name)]
        : name in given
          ? given[name]
          : spec.default;
    if (value === undefined) {
      throw new Error(`${where}: ${component.name} needs ${dashed(name)}`);
    }
    checkParam(spec, value, `${where}.${dashed(name)}`);
    out[name] = value;
  }
  return out;
}

function checkParam(spec: ParamSpec, value: unknown, where: string) {
  const bad = (expected: string) => {
    throw new Error(
      `${where} should be ${expected}, got ${JSON.stringify(value)}`,
    );
  };
  if (value === null) {
    // explicitly nothing: components treat it as "none"
    return;
  }
  switch (spec.type) {
    case "number":
      if (typeof value !== "number") bad("a number");
      break;
    case "boolean":
      if (typeof value !== "boolean") bad("true or false");
      break;
    case "string":
      if (typeof value !== "string") bad("text");
      break;
    case "strings":
      if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
        bad("a list of text");
      break;
    case "choice":
      if (!spec.choices?.includes(value as string))
        bad(`one of ${spec.choices?.join(", ")}`);
      break;
  }
}

export const camel = (s: string) =>
  s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
export const dashed = (s: string) =>
  s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
