import { State } from "../types";
import { BuildOpts, GameBuilder, GameData } from "./builder";
import {
  parseDefinition,
  readDefinition,
  resolveOptions,
  resolveParams,
} from "./definition";
import { Component, GameDefinition, SECTIONS, SetBy, sectionOf } from "./types";
import {
  bag,
  board,
  dealtGrid,
  pool,
  rack,
  refill,
  leftovers,
} from "./components/table";
import {
  connected,
  swapTile,
  letterValues,
  lift,
  outOfTiles,
  draw,
  place,
  swap,
  wholeGrid,
} from "./components/placing";
import {
  allFound,
  byLength,
  countHint,
  letterPuzzle,
  minLength,
  notRepeated,
  rank,
  realWords,
  spell,
  trace,
  usesLetter,
  words,
} from "./components/words";
import {
  guess,
  guessGrid,
  markLetters,
  outOfGuesses,
  secretWord,
  solved,
} from "./components/guess";
import {
  anagram,
  flipCommand,
  flipEachTurn,
  tilesOwned,
} from "./components/anagrams";
import {
  hiddenWord,
  hiddenWords,
  markFound,
  markLine,
  perWord,
  startHint,
} from "./components/search";
import { end, idleTurns, pass, shuffle, timeLimit } from "./components/common";

/** Every component games can be made of, in the order they're documented */
export const COMPONENT_LIST: Component[] = [
  // table
  bag,
  board,
  rack,
  dealtGrid,
  pool,
  letterPuzzle,
  hiddenWords,
  secretWord,
  guessGrid,
  // as each turn starts
  flipEachTurn,
  // making a play
  place,
  trace,
  spell,
  guess,
  anagram,
  markLine,
  // checking it
  realWords,
  minLength,
  connected,
  wholeGrid,
  usesLetter,
  notRepeated,
  hiddenWord,
  // scoring it
  letterValues,
  byLength,
  perWord,
  tilesOwned,
  // after it
  refill,
  markLetters,
  markFound,
  rank,
  // committing plays
  draw,
  // instead of playing
  swap,
  pass,
  // any time
  shuffle,
  flipCommand,
  lift,
  swapTile,
  words,
  countHint,
  startHint,
  end,
  // ending
  outOfTiles,
  idleTurns,
  timeLimit,
  allFound,
  solved,
  outOfGuesses,
  leftovers,
];

const key = (section: string, name: string) => `${section}/${name}`;

/** Every component, by section and name (the same name can mean different things in two sections) */
export const COMPONENTS: Record<string, Component> = Object.fromEntries(
  COMPONENT_LIST.map((c) => [key(c.section, c.name), c]),
);

/** A component, by the section it's in and its name */
export function componentAt(section: string, name: string) {
  return COMPONENTS[key(section, name)];
}

/** Components that deal tiles from the tile set, so games using them need one */
const USES_TILES = new Set(["bag", "dealt-grid", "hidden-words"]);

/** The components of a definition, in the order they're built, with where they are in it */
function componentsOf(def: GameDefinition) {
  return SECTIONS.flatMap(({ section, path }) =>
    Object.entries(sectionOf(def, section)).map(([k, params]) => {
      const name = params.use ?? k;
      const component = componentAt(section, name);
      const where = `${def.id}: ${path.join(".")}.${k}`;
      if (component == null) {
        const elsewhere = COMPONENT_LIST.filter((c) => c.name === name).map(
          (c) => SECTIONS.find((s) => s.section === c.section)!.path.join("."),
        );
        throw new Error(
          elsewhere.length
            ? `${where}: ${name} belongs under ${elsewhere.join(" or ")}`
            : `${where}: there's no component called ${name}${params.use ? "" : " (to use one under another name, give it `use: <component>`)"}`,
        );
      }
      return { key: k, component, params, where };
    }),
  );
}

/** Whether the game needs a tile set to be played */
export function needsTiles(def: GameDefinition) {
  return componentsOf(def).some(({ component }) =>
    USES_TILES.has(component.name),
  );
}

/** Whether the game can be played by several players: taking turns, or online at once */
export function isMultiplayerGame(def: GameDefinition) {
  return def.players.max > 1;
}

/**
 * The part of a game players can set when writing puzzles for others (e.g. the secret word),
 * with its parameters as the settings make them; none for games without one
 */
export function puzzleSetter(
  def: GameDefinition,
  chosen: Record<string, unknown> = {},
): { key: string; setBy: SetBy; params: Record<string, unknown> } | undefined {
  const options = resolveOptions(def, chosen);
  for (const { key: k, component, params, where } of componentsOf(def)) {
    if (component.setBy) {
      return {
        key: k,
        setBy: component.setBy,
        params: resolveParams(component, params, options, where),
      };
    }
  }
  return undefined;
}

export type MakeGameOpts = BuildOpts & {
  /** Settings chosen for the game's options; their defaults otherwise */
  options?: Record<string, unknown>;
  /**
   * Parameters set from code rather than YAML, by component key (e.g. a fixed answer, for
   * testing). They replace the definition's
   */
  overrides?: Record<string, Record<string, unknown>>;
};

/** Makes a game from its definition, the data it's played with, and the settings chosen */
export function makeGame(
  def: GameDefinition,
  data: GameData,
  opts: MakeGameOpts = {},
): State {
  const options = resolveOptions(def, opts.options);
  const g = new GameBuilder(def, data, opts);
  for (const { key: k, component, params, where } of componentsOf(def)) {
    const p = resolveParams(
      component,
      { ...params, ...opts.overrides?.[k] },
      options,
      where,
    );
    g.building = component.section;
    component.build(p, g);
  }
  return g.build();
}

/** Checks a definition's components and parameters, with its options' defaults */
function check(def: GameDefinition) {
  const options = resolveOptions(def);
  for (const { component, params, where } of componentsOf(def)) {
    resolveParams(component, params, options, where);
  }
  for (const [name, spec] of Object.entries(def.options)) {
    if (!JSON.stringify(def).includes(`"$${name}"`)) {
      throw new Error(`${def.id}: option ${name} isn't used by any component`);
    }
    if (spec.choices && typeof spec.default !== "string") {
      throw new Error(
        `${def.id}: option ${name} has choices, so its default should be one of them`,
      );
    }
  }
}

/** Checks a definition received from elsewhere (e.g. another player), as if read from YAML */
export function checkDefinition(raw: unknown): GameDefinition {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("A game definition should be a map of settings");
  }
  const def = readDefinition(raw as Record<string, unknown>);
  check(def);
  return def;
}

/** Game definitions, read from YAML: each game is defined completely in its own file */
export class GameLibrary {
  private games = new Map<string, GameDefinition>();

  /** @param sources YAML text of each game, by file name (for error messages) */
  constructor(sources: Record<string, string> = {}) {
    for (const [file, text] of Object.entries(sources)) {
      const def = parseDefinition(text, file);
      if (this.games.has(def.id)) {
        throw new Error(`There are two games with the id ${def.id}`);
      }
      check(def);
      this.games.set(def.id, def);
    }
  }

  /** Adds a game from its YAML, replacing any with the same id */
  add(text: string, source?: string): GameDefinition {
    const def = parseDefinition(text, source);
    check(def);
    this.games.set(def.id, def);
    return def;
  }

  get(id: string): GameDefinition | undefined {
    return this.games.get(id);
  }

  /** The game with the id, or an error listing the games there are */
  require(id: string): GameDefinition {
    const def = this.games.get(id);
    if (def == null) {
      throw new Error(
        `There's no game called ${id} (there are ${[...this.games.keys()].join(", ")})`,
      );
    }
    return def;
  }

  list(): GameDefinition[] {
    return [...this.games.values()];
  }
}
