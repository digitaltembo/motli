import {
  builtinGames,
  GameConfig,
  GameDefinition,
  gameMaker,
  GameLibrary,
  isNetworkGame,
  needsTiles,
  parseGameConfig as parseNetConfig,
  State,
} from "@motli/core";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Args, dataFile } from "./parseArgs";
import { loadDictionaryFromFile, loadTilesFromFile } from "./loader";
import { say } from "./text";

export type { GameConfig };

let library: GameLibrary | undefined;

/** The game to play: a built-in one by id, or one written in a YAML file */
export function loadDefinition(game: string): GameDefinition {
  library ??= builtinGames();
  if (/\.ya?ml$/i.test(game) || existsSync(game)) {
    if (!existsSync(game)) {
      throw new Error(say("games.noFile", { file: game }));
    }
    return library.add(readFileSync(game, "utf8"), game);
  }
  return library.require(game);
}

/** Options typed as their own flags, for the games that have them */
const SHORTCUTS = ["length", "size", "dimensions", "words", "time"] as const;

/** The settings chosen with --set name=value (and the shortcuts, like --size) */
export function chosenOptions(args: Args): Record<string, string | number> {
  const options: Record<string, string | number> = {};
  for (const name of SHORTCUTS) {
    if (args[name] != null) {
      options[name] = args[name];
    }
  }
  if (args["alternate-board"]) {
    options.layout = "alternate";
  }
  for (const pair of args.set ?? []) {
    const m = /^([\w-]+)=(.*)$/.exec(pair);
    if (!m) {
      throw new Error(say("games.setFormat", { pair }));
    }
    options[m[1]] = m[2];
  }
  return options;
}

/** The settings in the arguments that decide what game is made, with absolute file paths */
export function gameConfig(args: Args): GameConfig {
  const path = (p?: string) => (p ? resolve(p) : undefined);
  const definition = loadDefinition(args.game);
  return {
    game: definition.id,
    definition,
    options: chosenOptions(args),
    dictionary: path(args.dictionary) as string,
    tiles: path(args.tiles),
    answers: path(args.answers),
  };
}

/**
 * Checks game settings received from another player. A browser host sends file names
 * rather than paths, which are found among the generated data
 */
export function parseGameConfig(raw: unknown): GameConfig {
  const config = parseNetConfig(raw);
  return {
    ...config,
    dictionary: dataFile(config.dictionary) as string,
    tiles: dataFile(config.tiles),
    answers: dataFile(config.answers),
  };
}

/** Creates the initial state of the game selected by the command line arguments */
export async function createGame(args: Args): Promise<State> {
  return (await gameStarter(args))();
}

/**
 * Loads the game selected by the command line arguments, returning a function that creates
 * it afresh each time it's called (with the same settings and players, e.g. for /replay)
 */
export async function gameStarter(args: Args): Promise<() => State> {
  const config = gameConfig(args);
  const { definition } = config;
  let players = args.players as string[] | number | undefined;
  if (players != null && definition.turns.order !== "rotate") {
    console.warn(
      say(
        isNetworkGame(definition)
          ? "games.playersAtOnce"
          : "games.playersAlone",
        { game: definition.name },
      ),
    );
    players = undefined;
  }
  const make = await prepareGame(config);
  return () => make(players);
}

/**
 * Loads everything the game needs, returning a function that creates it synchronously
 * (so in networked games, it can be created with the shared random source)
 */
export async function prepareGame(
  config: GameConfig,
): Promise<(players?: string[] | number) => State> {
  const { definition } = config;
  const dictionary = await loadDictionaryFromFile(config.dictionary);
  const tilesNeeded = needsTiles(definition);
  if (tilesNeeded && !config.tiles) {
    throw new Error(say("games.needsTiles"));
  }
  const tiles =
    tilesNeeded && config.tiles
      ? await loadTilesFromFile("bag", config.tiles)
      : undefined;
  const answers = config.answers
    ? await loadDictionaryFromFile(config.answers)
    : undefined;
  return gameMaker(config, { dictionary, tiles, answers });
}

/** The games there are, and their settings, for --list */
export function listGames(): string {
  library ??= builtinGames();
  return library
    .list()
    .map((def) => {
      const alone = def.players.min === 1;
      const who = say(
        def.players.max === 1
          ? "list.alone"
          : def.turns.order === "rotate"
            ? alone
              ? "list.aloneOrTurns"
              : "list.turns"
            : alone
              ? "list.aloneOrOnline"
              : "list.online",
        { max: def.players.max },
      );
      const options = Object.entries(def.options).map(([name, o]) => {
        const depends = Object.entries(o["default-for"] ?? {}).flatMap(
          ([other, values]) =>
            Object.entries(values).map(([value, d]) =>
              say("list.defaultFor", { value: d, option: other, when: value }),
            ),
        );
        return say("list.option", {
          name,
          values: o.choices ? o.choices.join("|") : `<${typeof o.default}>`,
          description: o.description ?? o.label,
          default: o.default,
          dependents: depends.join(""),
        });
      });
      return [
        say("list.game", { id: def.id, name: def.name, who }),
        `      ${def.description}`,
        ...options,
      ].join("\n");
    })
    .join("\n");
}

/** Whether the game can be hosted for other players */
export function canHost(args: Args) {
  return isNetworkGame(loadDefinition(args.game));
}
