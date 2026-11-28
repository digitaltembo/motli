import { COMPONENT_LIST } from "./library";
import { dashed } from "./definition";
import {
  Component,
  GAME_SCHEMA_VERSION,
  ParamSpec,
  Section,
  SECTIONS,
} from "./types";

type Schema = Record<string, unknown>;

/** What each part of a game is for, shown by editors */
const PART_DOCS: Record<Section, string> = {
  table: "The tiles and boards set out before play",
  start: "What happens as each player's turn starts (when taking turns)",
  make: "How a play's word is made: exactly one component",
  check:
    "What a play must satisfy, in order; the first it fails is the error shown",
  score: "How a play scores",
  then: "What follows a play (e.g. refilling the rack)",
  commit:
    "How plays are committed, when they aren't as they're entered (e.g. WordRush' /draw)",
  instead: "What a player can do instead of playing, using up their turn",
  anytime: "Commands that don't use up a turn",
  end: "How the game ends, and what happens when it does",
};

/** A parameter: its own type, or null (none), or `$option` for a setting's value */
function paramSchema(spec: ParamSpec): Schema {
  const own: Schema =
    spec.type === "number"
      ? { type: "number" }
      : spec.type === "boolean"
        ? { type: "boolean" }
        : spec.type === "string"
          ? { type: "string" }
          : spec.type === "strings"
            ? { type: "array", items: { type: "string" } }
            : spec.type === "choice"
              ? { enum: [...(spec.choices ?? [])] }
              : {};
  const base: Schema = { description: spec.doc };
  if (spec.default !== undefined) {
    base.default = spec.default;
  }
  if (spec.type === "any") {
    return base;
  }
  return {
    ...base,
    anyOf: [own, { type: "null" }, { $ref: "#/definitions/optionRef" }],
  };
}

/** Where a component's parameters are defined in the schema */
const refTo = (c: Component) => ({
  $ref: `#/definitions/components/${c.section}/${c.name}`,
});

/** A component's parameters, defined once and referred to wherever it can go */
function componentDefinition(c: Component): Schema {
  const required = Object.entries(c.params)
    .filter(([, spec]) => (spec as ParamSpec).default === undefined)
    .map(([name]) => dashed(name));
  const object: Schema = {
    description: c.doc,
    type: "object",
    properties: {
      use: {
        description: "The component, when it's under another name",
        const: c.name,
      },
      ...Object.fromEntries(
        Object.entries(c.params).map(([name, spec]) => [
          dashed(name),
          paramSchema(spec as ParamSpec),
        ]),
      ),
    },
    additionalProperties: false,
  };
  if (required.length) {
    object.required = required;
  }
  return object;
}

/** The components that can go in a part of a game, by name, or by another key with `use` */
function partSchema(section: Section): Schema {
  const components = COMPONENT_LIST.filter((c) => c.section === section);
  const map: Schema = {
    type: "object",
    properties: Object.fromEntries(
      components.map((c) => [
        c.name,
        {
          description: c.doc,
          // nothing, for the defaults (when it has no required parameters)
          anyOf: Object.values(c.params).some(
            (spec) => (spec as ParamSpec).default === undefined,
          )
            ? [refTo(c)]
            : [refTo(c), { type: "null" }],
        },
      ]),
    ),
    additionalProperties: {
      description:
        "A component under another name, saying which it is with `use`",
      anyOf: components.map((c) => ({
        allOf: [refTo(c), { required: ["use"] }],
      })),
    },
  };
  if (section === "make") {
    return {
      description: PART_DOCS[section],
      ...map,
      minProperties: 1,
      maxProperties: 1,
    };
  }
  return { description: PART_DOCS[section], anyOf: [map, { type: "null" }] };
}

/** Parts that are maps of other parts, e.g. turn → play → make */
function nested(path: readonly string[]) {
  return SECTIONS.filter(
    (s) =>
      s.path.length === path.length + 1 &&
      path.every((key, i) => s.path[i] === key),
  );
}

const PATH_DOCS: Record<string, string> = {
  turns: "Who plays when",
  turn: "What a turn consists of",
  "turn.play": "Playing a word, in the order it happens",
};

/**
 * JSON Schema for game files (games/*.yaml), generated from the components, so editors can
 * check and complete them. Written to games/game.schema.json by `npm run games`
 */
export function gameSchema(): Schema {
  const part = (path: string[]): Schema => {
    const children = nested(path);
    const properties: Schema = Object.fromEntries(
      children.map((s) => [s.path[path.length], partSchema(s.section)]),
    );
    if (path.join(".") === "turns") {
      properties.order = {
        description:
          "rotate: players take turns, one after another (the default). together: everyone plays at once, each at their own screen, online",
        enum: ["rotate", "together"],
        default: "rotate",
      };
    }
    if (path.join(".") === "turn") {
      properties.play = part(["turn", "play"]);
    }
    const object: Schema = {
      description: PATH_DOCS[path.join(".")],
      type: "object",
      properties,
      additionalProperties: false,
    };
    if (path.join(".") === "turn") {
      object.required = ["play"];
    }
    if (path.join(".") === "turn.play") {
      object.required = ["make"];
    }
    return object;
  };
  const top = SECTIONS.filter((s) => s.path.length === 1);
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: "https://motli.dev/game.schema.json",
    title: `motli game, file format version ${GAME_SCHEMA_VERSION}`,
    description:
      "A word game, defined completely in one file: what's on the table, who plays when, what a turn consists of, and how it ends. Generated from the components by `npm run games -w @motli/core`; see README.md and COMPONENTS.md",
    type: "object",
    required: ["schema", "id", "name", "description", "turn"],
    additionalProperties: false,
    properties: {
      schema: {
        description: `The version of the game file format this game is written in. This schema is for version ${GAME_SCHEMA_VERSION}`,
        const: GAME_SCHEMA_VERSION,
      },
      id: {
        description:
          "How the game is chosen, e.g. -g gridwords; the file's name without .yaml",
        type: "string",
        pattern: "^[a-z0-9-]+$",
      },
      name: { description: "What the game is called", type: "string" },
      description: {
        description: "A sentence or two on what the game is",
        type: "string",
        minLength: 1,
      },
      players: {
        description: "How many can play",
        type: "object",
        additionalProperties: false,
        properties: {
          min: {
            description: "Fewest players",
            type: "integer",
            minimum: 1,
            default: 1,
          },
          max: {
            description: "Most players (1: only alone)",
            type: "integer",
            minimum: 1,
            default: 1,
          },
        },
      },
      options: {
        description:
          "Settings players choose when starting a game, used in parameters as $name",
        type: "object",
        additionalProperties: { $ref: "#/definitions/option" },
      },
      turns: part(["turns"]),
      turn: part(["turn"]),
      ...Object.fromEntries(top.map((s) => [s.path[0], partSchema(s.section)])),
      instructions: {
        description:
          "How to play, replacing the instructions derived from the components",
        type: "string",
      },
      notes: {
        description: "Extra lines added to the derived instructions",
        type: "string",
      },
      daily: {
        description:
          "Whether the game has a daily puzzle, the same for everyone on a given day with the same settings",
        type: "boolean",
        default: false,
      },
    },
    definitions: {
      components: Object.fromEntries(
        SECTIONS.map(({ section }) => [
          section,
          Object.fromEntries(
            COMPONENT_LIST.filter((c) => c.section === section).map((c) => [
              c.name,
              componentDefinition(c),
            ]),
          ),
        ]),
      ),
      optionRef: {
        description: "The value of one of the game's options",
        type: "string",
        pattern: "^\\$[a-zA-Z][\\w-]*$",
      },
      option: {
        type: "object",
        required: ["label", "default"],
        additionalProperties: false,
        properties: {
          label: { description: "Shown next to the setting", type: "string" },
          description: {
            description: "Longer explanation, for command line help",
            type: "string",
          },
          default: { type: ["number", "boolean", "string"] },
          min: { description: "For numbers", type: "number" },
          max: { description: "For numbers", type: "number" },
          step: { description: "For numbers", type: "number" },
          choices: {
            description:
              "For settings picked from a list; must include the default",
            type: "array",
            items: { type: "string" },
          },
          "default-for": {
            description:
              "Defaults that depend on another option's value: by the other option, then by its value, which is a number, a range (3-5, or 3+ for 3 and up) or a choice. E.g. dimensions: { 3+: 5 } for a smaller board with 3 or more dimensions",
            type: "object",
            additionalProperties: {
              type: "object",
              additionalProperties: { type: ["number", "boolean", "string"] },
            },
          },
        },
      },
    },
  };
}
