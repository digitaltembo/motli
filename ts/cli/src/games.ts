import {
  builtinGames,
  GameConfig,
  GameData,
  GameDefinition,
  gameMaker,
  GameLibrary,
  canShare,
  checkPuzzles,
  currentPuzzle,
  dayOf,
  decodeSharedGame,
  encodeSharedGame,
  isNetworkGame,
  makeDaily,
  makeShared,
  needsTiles,
  Overrides,
  puzzleKind,
  shareGame,
  splitPuzzles,
  startOfDay,
  parseGameConfig as parseNetConfig,
  State,
} from "@motli/core";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
  const definition = loadDefinition(args.game);
  return {
    game: definition.id,
    definition,
    options: chosenOptions(args),
    ...dataPaths(args),
  };
}

/** The data files in the arguments, as absolute paths */
function dataPaths(args: Args) {
  const path = (p?: string) => (p ? resolve(p) : undefined);
  return {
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
  if (args.shared != null) {
    const shared = decodeSharedGame(readFileSync(args.shared, "utf8"));
    // its own definition, so games written by whoever shared it can be played too
    const make = await prepareGame({
      game: shared.definition.id,
      definition: shared.definition,
      options: shared.options,
      ...dataPaths(args),
    });
    const start = () => makeShared(shared, (o) => make(undefined, o));
    // made now, so puzzles that can't be played yet (or any more) say so straight away
    start();
    return start;
  }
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
  const day = args.daily;
  if (day != null && !definition.daily) {
    throw new Error(say("games.noDaily", { game: definition.name }));
  }
  const make = await prepareGame(config);
  return day != null
    ? () => makeDaily(definition, config.options, () => make(players), day)
    : () => make(players);
}

/**
 * Loads everything the game needs, returning a function that creates it synchronously
 * (so in networked games, it can be created with the shared random source)
 */
export async function prepareGame(
  config: GameConfig,
): Promise<(players?: string[] | number, overrides?: Overrides) => State> {
  return gameMaker(config, await loadGameData(config));
}

/** Loads the dictionary, and the tiles and answers if the game uses them */
async function loadGameData(config: GameConfig): Promise<GameData> {
  const dictionary = await loadDictionaryFromFile(config.dictionary);
  const tilesNeeded = needsTiles(config.definition);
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
  return { dictionary, tiles, answers };
}

/**
 * Writes puzzles for the game chosen by the command line arguments to a file for other
 * players (--share), from a file of them, one per line (--puzzles). Each is checked first
 */
export async function shareToFile(args: Args & { share: string }) {
  const config = gameConfig(args);
  const { definition, options } = config;
  if (args.puzzles == null) {
    throw new Error(say("games.needsPuzzles"));
  }
  const kind = puzzleKind(definition, options);
  if (kind == null || !canShare(definition, options)) {
    throw new Error(say("games.cantShare", { game: definition.name }));
  }
  const puzzles = splitPuzzles(
    definition,
    options,
    readFileSync(args.puzzles === "-" ? 0 : args.puzzles, "utf8"),
  );
  const problems = checkPuzzles(
    definition,
    options,
    puzzles,
    await loadGameData(config),
  );
  if (problems.length) {
    throw new Error(problems.join("\n"));
  }
  const shared = shareGame(definition, options, puzzles, {
    from: args.starting ? startOfDay(args.starting) : startOfDay(dayOf()),
    every: args.every,
  });
  writeFileSync(args.share, encodeSharedGame(shared));
  const last = currentPuzzle(shared, new Date(8.64e15));
  return say("games.shared", {
    file: args.share,
    count: puzzles.length,
    game: definition.name,
    from: new Date(shared.from).toLocaleString(),
    until: last.status === "over" ? last.until.toLocaleString() : "",
  });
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
        say("list.game", {
          id: def.id,
          name: def.name,
          who: def.daily ? `${who}${say("list.daily")}` : who,
        }),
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
