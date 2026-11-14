import { anagrams } from "../rulesets/anagrams";
import { bananagrams } from "../rulesets/bananagrams";
import { boggle } from "../rulesets/boggle";
import { scrabble } from "../rulesets/scrabble";
import { spellingBee } from "../rulesets/spellingBee";
import { wordle } from "../rulesets/wordle";
import { wordSearch } from "../rulesets/wordSearch";
import { TileSet } from "../TileSet";
import { Dictionary, State } from "../types";

/** Games where players take turns, which can be played by several players */
export const TURN_BASED_GAMES: string[] = [
  "scrabble",
  "nd-scrabble",
  "anagrams",
];

/** Games that can be played over a network: the turn-based ones, and ones played at the same time */
export const NETWORK_GAMES: string[] = [
  ...TURN_BASED_GAMES,
  "boggle",
  "bananagrams",
];

/**
 * The settings that decide what game is made, as sent to every player of a networked game,
 * so that each surface makes exactly the same game. Where to find the dictionary and tiles
 * is up to each surface: a file path from a terminal, a file name from a browser
 */
export type GameConfig = {
  game: string;
  dictionary: string;
  tiles?: string;
  answers?: string;
  /** wordle */
  length: number;
  /** boggle, nd-scrabble, word search; each game's own default if unset */
  size?: number;
  /** nd-scrabble */
  dimensions: number;
  /** word search */
  words: number;
  /** boggle, in seconds */
  time: number;
  /** scrabble: the Words With Friends board */
  "wwf-board": boolean;
};

/** Checks game settings received from another player */
export function parseGameConfig(raw: unknown): GameConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) =>
    c[k] == null || typeof c[k] === "string" ? (c[k] as string) : undefined;
  const num = (k: string) =>
    c[k] == null || Number.isFinite(c[k]) ? (c[k] as number) : undefined;
  if (
    !NETWORK_GAMES.includes(c.game as string) ||
    typeof c.dictionary !== "string"
  ) {
    throw new Error("Invalid game settings");
  }
  return {
    game: c.game as string,
    dictionary: c.dictionary,
    tiles: str("tiles"),
    answers: str("answers"),
    length: num("length") ?? 5,
    size: num("size"),
    dimensions: num("dimensions") ?? 3,
    words: num("words") ?? 10,
    time: num("time") ?? 180,
    "wwf-board": c["wwf-board"] === true,
  };
}

/** The loaded files a game is made from */
export type GameData = {
  dictionary: Dictionary;
  /** The bag; copied for each game, since games draw from it */
  tiles?: TileSet;
  answers?: Dictionary;
};

export function needsTiles(game: string) {
  return !["wordle", "spelling-bee"].includes(game);
}

/**
 * A function that makes the game synchronously, so in networked games it can be made with
 * the shared random source. Players are names, or how many there are; games played alone
 * ignore them
 */
export function gameMaker(
  config: GameConfig,
  data: GameData,
): (players?: string[] | number) => State {
  const { dictionary, answers } = data;
  const fresh = () => {
    if (!data.tiles) {
      throw new Error("A tile set must be provided to play");
    }
    return data.tiles.clone();
  };
  if (needsTiles(config.game)) {
    // fail now, rather than when the game starts
    fresh();
  }
  switch (config.game) {
    case "boggle":
      return (players) =>
        boggle(dictionary, fresh(), {
          size: config.size ?? 4,
          timeLimit: config.time,
          players,
        });
    case "scrabble":
      return (players) =>
        scrabble(dictionary, fresh(), {
          originalBoard: !config["wwf-board"],
          players,
        });
    case "nd-scrabble":
      return (players) =>
        scrabble(dictionary, fresh(), {
          dimensions: config.dimensions,
          size: config.size ?? 7,
          players,
        });
    case "spelling-bee":
      return () => spellingBee(dictionary, { answers });
    case "word-search":
      return () =>
        wordSearch(dictionary, fresh(), {
          size: config.size ?? 12,
          wordCount: config.words,
          answers,
        });
    case "bananagrams":
      return (players) => bananagrams(dictionary, fresh(), { players });
    case "anagrams":
      return (players) => anagrams(dictionary, fresh(), { players });
    case "wordle":
      return () => wordle(dictionary, { length: config.length, answers });
    default:
      throw new Error(`Unknown game ${config.game}`);
  }
}
