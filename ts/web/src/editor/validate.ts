import type { ValidateFunction } from "ajv";
import { load, YAMLException } from "js-yaml";
import {
  GameData,
  GameDefinition,
  GameLibrary,
  gameSchema,
  makeGame,
} from "@motli/core";
import { lineInfo, LineInfo, lineOf } from "./yamlPaths";
import { Schema, SchemaNav } from "./schemaNav";
import compiledValidator from "./gameValidator.generated.js";
import { say, TextKey } from "../text";

export type Problem = {
  /** 0-based, if it can be placed */
  line?: number;
  message: string;
};

export type Checked = {
  problems: Problem[];
  /** The game, if it's valid */
  definition?: GameDefinition;
};

let compiled: { validate: ValidateFunction; nav: SchemaNav } | undefined;

/** The schema's validator (compiled ahead of time), and its hints */
export function schema() {
  compiled ??= {
    validate: compiledValidator,
    nav: new SchemaNav(gameSchema() as Schema),
  };
  return compiled;
}

const TYPES = ["object", "array", "number", "integer", "boolean", "string"];
const typeWord = (type: string) =>
  TYPES.includes(type) ? say(`type.${type}` as TextKey) : type;

const pathOf = (instancePath: string) =>
  instancePath
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));

/** Where the keys that can go somewhere are listed, briefly */
function allowed(nav: SchemaNav, path: string[]) {
  const keys = nav.hint(path).keys.map((k) => k.key);
  return keys.length ? say("check.allowed", { keys: keys.join(", ") }) : "";
}

type PathMessage = { path: string[]; message: string };

/**
 * Validates a game against the schema, turning the validator's errors into a few plain
 * ones. A component's parameters can also be null or `$option`, and a key that isn't a
 * component's name could be one under another name (with `use`), so one mistake fails
 * several alternatives; only what explains it is kept
 */
export function schemaProblems(
  data: unknown,
  validate: ValidateFunction,
  nav: SchemaNav,
): PathMessage[] {
  if (validate(data)) {
    return [];
  }
  const errors = validate.errors ?? [];
  const valueAt = (path: string[]) =>
    path.reduce<unknown>(
      (v, k) => (v as Record<string, unknown> | undefined)?.[k],
      data,
    );
  const out: PathMessage[] = [];
  const add = (path: string[], message: string) => {
    if (
      !out.some(
        (o) => o.path.join(".") === path.join(".") && o.message === message,
      )
    ) {
      out.push({ path, message });
    }
  };
  // keys that aren't the name of a component where they are
  const aliases = errors
    .filter(
      (e) =>
        e.keyword === "anyOf" &&
        e.schemaPath.endsWith("additionalProperties/anyOf"),
    )
    .map((e) => pathOf(e.instancePath));
  const under = (path: string[], prefix: string[]) =>
    prefix.length <= path.length && prefix.every((k, i) => path[i] === k);
  for (const alias of aliases) {
    const parent = alias.slice(0, -1);
    const key = alias[alias.length - 1];
    const value = valueAt(alias) as Record<string, unknown> | null;
    const names = nav.hint(parent).keys.map((k) => k.key);
    const use =
      value != null && typeof value === "object" ? value.use : undefined;
    if (use == null) {
      add(alias, say("check.noSuch", { key, allowed: allowed(nav, parent) }));
    } else if (typeof use !== "string" || !names.includes(use)) {
      add(
        [...alias, "use"],
        say("check.noSuch", { key: use, allowed: allowed(nav, parent) }),
      );
    } else {
      // checked as the component it uses, under its own name
      const copy = structuredClone(data) as Record<string, unknown>;
      const map = parent.reduce<Record<string, unknown>>(
        (v, k) => v[k] as Record<string, unknown>,
        copy,
      );
      const params = { ...value };
      delete params.use;
      delete map[key];
      map[use] = params;
      for (const p of schemaProblems(copy, validate, nav)) {
        if (under(p.path, [...parent, use])) {
          add([...alias, ...p.path.slice(alias.length)], p.message);
        }
      }
    }
  }
  for (const e of errors) {
    const path = pathOf(e.instancePath);
    if (aliases.some((a) => under(path, a))) continue;
    if (e.keyword === "anyOf" || e.keyword === "allOf") continue;
    if (e.keyword === "type" && e.params.type === "null") continue;
    if (e.keyword === "pattern" && e.schemaPath.includes("optionRef")) continue;
    switch (e.keyword) {
      case "additionalProperties":
        add(
          [...path, e.params.additionalProperty],
          say("check.unknownKey", {
            key: e.params.additionalProperty,
            allowed: allowed(nav, path),
          }),
        );
        break;
      case "required":
        add(path, say("check.needs", { key: e.params.missingProperty }));
        break;
      case "enum":
        add(
          path,
          say("check.oneOf", {
            values: (e.params.allowedValues as unknown[]).join(", "),
          }),
        );
        break;
      case "const":
        add(
          path,
          say("check.shouldBe", {
            value: JSON.stringify(e.params.allowedValue),
          }),
        );
        break;
      case "type": {
        const types = (
          Array.isArray(e.params.type) ? e.params.type : [e.params.type]
        ) as string[];
        add(
          path,
          say("check.shouldBe", {
            value: types.map(typeWord).join(say("check.or")),
          }),
        );
        break;
      }
      case "minProperties":
      case "maxProperties":
        add(path, say("check.oneComponent"));
        break;
      default:
        add(path, e.message ?? say("check.notAllowed"));
    }
  }
  // "should be a map" alongside a more specific message about the same thing is noise
  const notAMap = say("check.shouldBe", { value: typeWord("object") });
  return out.filter(
    (o) =>
      !(
        o.message === notAMap &&
        out.some((p) => p !== o && under(p.path, o.path))
      ),
  );
}

/** Where a message from reading or making the game is about, from the path it starts with */
function lineOfMessage(lines: LineInfo[], message: string) {
  const m = /^[\w-]+: ([a-z][\w-]*(?:\.[\w$-]+)*)/.exec(message);
  if (m) {
    const line = lineOf(lines, m[1].split("."));
    if (line != null) return line;
  }
  // e.g. "connected (which goes with place) needs ...": the component it names
  const named = /^(?:[\w-]+: )?([a-z][\w-]*)\b/.exec(
    message.replace(/^[\w-]+: /, ""),
  );
  if (named) {
    const i = lines.findIndex((l) => l.key === named[1]);
    if (i >= 0) return i;
  }
  const option = /option (\w[\w-]*)/.exec(message);
  if (option) {
    return lineOf(lines, ["options", option[1]]);
  }
  return undefined;
}

/**
 * Checks a game file: that it's YAML, that it fits the schema, and that the game can be read
 * and made (with the data given, if any), which catches what the schema can't (like a check
 * that needs a component the game doesn't have)
 */
export function checkGame(text: string, data?: GameData): Checked {
  const lines = lineInfo(text);
  let raw: unknown;
  try {
    raw = load(text);
  } catch (e) {
    const err = e as YAMLException;
    return {
      problems: [
        {
          // the end of the file is reported as the line after it
          line:
            err.mark?.line == null
              ? undefined
              : Math.min(err.mark.line, lines.length - 1),
          message: say("check.yaml", { reason: err.reason }),
        },
      ],
    };
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      problems: [
        {
          line: 0,
          message: say("check.notAMap"),
        },
      ],
    };
  }
  const { validate, nav } = schema();
  const found = schemaProblems(raw, validate, nav);
  if (found.length) {
    return {
      problems: found.map((e) => ({
        line: lineOf(lines, e.path) ?? 0,
        message: e.path.length
          ? `${e.path.join(".")}: ${e.message}`
          : e.message,
      })),
    };
  }
  let definition: GameDefinition;
  try {
    definition = new GameLibrary().add(text, "game");
  } catch (e) {
    const message = (e as Error).message;
    return { problems: [{ line: lineOfMessage(lines, message), message }] };
  }
  if (data) {
    try {
      makeGame(definition, data, {
        players: definition.players.max > 1 ? 2 : undefined,
      });
    } catch (e) {
      const message = (e as Error).message;
      return { problems: [{ line: lineOfMessage(lines, message), message }] };
    }
  }
  return { problems: [], definition };
}
