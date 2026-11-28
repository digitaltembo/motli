import {
  builtinGames,
  ConciseDictionary,
  CreateGame,
  Dictionary,
  GameConfig,
  GameData,
  GameDefinition,
  gameMaker,
  isNetworkGame,
  makeDaily,
  makeShared,
  parseGameConfig,
  SharedGame,
  State,
  TileSet,
  optionValues,
} from "@motli/core";
import { customGame } from "./custom";
import { say } from "../text";

/** Values chosen for a game's options, by option name */
export type Settings = Record<string, number | boolean | string>;

/**
 * The games, from their YAML definitions: the best known first, each followed by its
 * variants (whose ids start with its id and a dash)
 */
export const GAMES: GameDefinition[] = (() => {
  const list = builtinGames().list();
  const ORDER = [
    "gridwords",
    "wordrush",
    "wordguess",
    "wordsnake",
    "anagrams",
    "mixwords",
    "wordsearch",
  ];
  const family = (g: GameDefinition) =>
    ORDER.find((id) => g.id === id || g.id.startsWith(`${id}-`));
  const rank = (g: GameDefinition) => {
    const i = ORDER.indexOf(family(g) ?? "");
    return i < 0 ? ORDER.length : i;
  };
  return [...list].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(a.id !== family(a)) - Number(b.id !== family(b)) ||
      a.name.localeCompare(b.name),
  );
})();

/** A built-in game, or one written in the editor */
export function gameById(id: string): GameDefinition | undefined {
  return GAMES.find((g) => g.id === id) ?? customGame(id)?.definition;
}

/** Whether a game can be hosted online: one for several players */
export function canHost(id: string) {
  const def = gameById(id);
  return def != null && isNetworkGame(def);
}

export type GameOptions = {
  game: string;
  /** Names, for hot seat play in turn-based games; one name (or none) is solo */
  players: string[];
  /** The settings chosen for each game, by game id, remembered between games */
  settings: Record<string, Settings>;
  /** Set to play the day's puzzle (YYYY-MM-DD), for games that have one; not remembered */
  daily?: string;
  /** Set to play a game another player shared, instead of the one chosen; not remembered */
  shared?: SharedGame;
};

export const DEFAULT_OPTIONS: GameOptions = {
  game: "gridwords",
  players: [],
  settings: {},
};

/** Options as stored, which may be from before games had settings, or name a game gone since */
export function storedOptions(raw: Partial<GameOptions>): GameOptions {
  return {
    game: raw.game && gameById(raw.game) ? raw.game : DEFAULT_OPTIONS.game,
    players: Array.isArray(raw.players) ? raw.players : [],
    settings:
      raw.settings && typeof raw.settings === "object" ? raw.settings : {},
  };
}

/** The settings chosen for a game, with its defaults for any not chosen */
export function settingsFor(opts: GameOptions, def: GameDefinition): Settings {
  // defaults can depend on other settings, e.g. a smaller board with more dimensions
  return optionValues(def, opts.settings[def.id] ?? {}) as Settings;
}

export type Corpus = {
  dictionary: Dictionary;
  tiles: TileSet;
  answers?: Dictionary;
};

const DATA = "data/";
/** The data files this page serves (see vite.config.mts) */
const DICTIONARY = "en-letterpress-dict.json";
const TILES = "en-norvig-100tiles.json";
const ANSWERS = "we-simple-en-restricted-corpus.json";
const DATA_FILES = [DICTIONARY, TILES, ANSWERS];

async function fetchJson(file: string) {
  const response = await fetch(DATA + file);
  if (!response.ok) {
    throw new Error(say("data.couldntLoad", { file, status: response.status }));
  }
  return response.json();
}

/** Loads the dictionary and tiles the games are played with */
export async function loadCorpus(): Promise<Corpus> {
  const [dict, tiles, answers] = await Promise.all([
    fetchJson(DICTIONARY),
    fetchJson(TILES),
    fetchJson(ANSWERS).catch(() => undefined),
  ]);
  return {
    dictionary: new ConciseDictionary(dict),
    tiles: TileSet.fromCorpusTileSet("bag", tiles),
    answers: answers ? new ConciseDictionary(answers) : undefined,
  };
}

/**
 * The settings that make the chosen game, as sent to other players in online games. Files
 * are named rather than given as paths; terminals find them among the generated data
 */
export function gameConfig(corpus: Corpus, opts: GameOptions): GameConfig {
  const definition = gameById(opts.game) ?? builtinGames().require(opts.game);
  return {
    game: definition.id,
    definition,
    options: settingsFor(opts, definition),
    dictionary: DICTIONARY,
    tiles: TILES,
    answers: corpus.answers ? ANSWERS : undefined,
  };
}

/** Creates a new game; every game gets its own copy of the tiles */
export function createGame(corpus: Corpus, opts: GameOptions): State {
  if (opts.shared) {
    const shared = opts.shared;
    const make = gameMaker(shared, corpus);
    return makeShared(shared, (overrides) => make(undefined, overrides));
  }
  const config = gameConfig(corpus, opts);
  const players =
    config.definition.turns.order === "rotate" && opts.players.length > 1
      ? opts.players
      : undefined;
  const make = gameMaker(config, corpus);
  return opts.daily && config.definition.daily
    ? makeDaily(
        config.definition,
        config.options,
        () => make(players),
        opts.daily,
      )
    : make(players);
}

/**
 * Makes games from settings sent by an online game's host, a browser or a terminal. The
 * files they name must be ones this page has, since browsers can't open paths
 */
export async function onlineGame(
  corpus: Corpus,
  raw: unknown,
): Promise<CreateGame> {
  const config = parseGameConfig(raw);
  const name = (path?: string) => path?.split(/[\\/]/).pop();
  const files = {
    dictionary: name(config.dictionary),
    tiles: name(config.tiles),
  };
  const has = { dictionary: DATA_FILES, tiles: [TILES] };
  for (const [kind, file] of Object.entries(files)) {
    if (file != null && !has[kind as keyof typeof has].includes(file)) {
      throw new Error(
        say(
          kind === "dictionary"
            ? "data.missingDictionary"
            : "data.missingTiles",
          { file },
        ),
      );
    }
  }
  const data: GameData = {
    dictionary:
      files.dictionary === DICTIONARY
        ? corpus.dictionary
        : new ConciseDictionary(await fetchJson(files.dictionary!)),
    tiles: files.tiles ? corpus.tiles : undefined,
    // a host's own answers list is only used for picking puzzles, which online games don't
    answers: corpus.answers,
  };
  return gameMaker(config, data);
}
