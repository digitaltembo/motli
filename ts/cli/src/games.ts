import {
  gameMaker,
  needsTiles,
  parseGameConfig as parseNetConfig,
  State,
} from "@motli/core";
import { resolve } from "node:path";
import { Args, dataFile, NETWORK_GAMES, TURN_BASED_GAMES } from "./parseArgs";

export { TURN_BASED_GAMES };
import { loadDictionaryFromFile, loadTilesFromFile } from "./loader";

/** Options needed to create a game, as sent to other players in networked games */
export type GameConfig = Pick<
  Args,
  | "game"
  | "dictionary"
  | "tiles"
  | "answers"
  | "length"
  | "size"
  | "dimensions"
  | "words"
  | "time"
  | "wwf-board"
>;

/** The settings in the arguments that decide what game is made, with absolute file paths */
export function gameConfig(args: Args): GameConfig {
  const path = (p?: string) => (p ? resolve(p) : undefined);
  return {
    game: args.game,
    dictionary: path(args.dictionary) as string,
    tiles: path(args.tiles),
    answers: path(args.answers),
    length: args.length,
    size: args.size,
    dimensions: args.dimensions,
    words: args.words,
    time: args.time,
    "wwf-board": args["wwf-board"],
  };
}

/**
 * Checks game settings received from another player. A browser host sends file names
 * rather than paths, which are found among the generated data
 */
export function parseGameConfig(raw: unknown): GameConfig {
  const config = parseNetConfig(raw) as GameConfig;
  return {
    ...config,
    dictionary: dataFile(config.dictionary) as string,
    tiles: dataFile(config.tiles),
    answers: dataFile(config.answers),
  };
}

/** Creates the initial state of the game selected by the command line arguments */
export async function createGame(args: Args): Promise<State> {
  const players = args.players as string[] | number | undefined;
  if (players != null && !TURN_BASED_GAMES.includes(args.game)) {
    console.warn(
      NETWORK_GAMES.includes(args.game)
        ? `${args.game} is played at the same time, so multiplayer needs a screen each: use --host and --join. Ignoring --players`
        : `${args.game} isn't turn-based; ignoring --players`,
    );
    return (await prepareGame(args))();
  }
  return (await prepareGame(args))(players);
}

/**
 * Loads everything the game needs, returning a function that creates it synchronously
 * (so in networked games, it can be created with the shared random source)
 */
export async function prepareGame(
  args: GameConfig,
): Promise<(players?: string[] | number) => State> {
  const dictionary = await loadDictionaryFromFile(args.dictionary);
  if (needsTiles(args.game) && !args.tiles) {
    throw new Error("A tile set (--tiles) must be provided to play");
  }
  const tiles =
    needsTiles(args.game) && args.tiles
      ? await loadTilesFromFile("bag", args.tiles)
      : undefined;
  const answers = args.answers
    ? await loadDictionaryFromFile(args.answers)
    : undefined;
  return gameMaker(args, { dictionary, tiles, answers });
}
