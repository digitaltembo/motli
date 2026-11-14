import {
  ConciseDictionary,
  CreateGame,
  Dictionary,
  GameConfig,
  GameData,
  gameMaker,
  NETWORK_GAMES,
  parseGameConfig,
  State,
  TileSet,
  TURN_BASED_GAMES,
} from "@motli/core";

export { NETWORK_GAMES };

export const GAMES = [
  { id: "scrabble", name: "Scrabble", turns: true },
  { id: "bananagrams", name: "Bananagrams", turns: false },
  { id: "wordle", name: "Wordle", turns: false },
  { id: "boggle", name: "Boggle", turns: false },
  { id: "anagrams", name: "Anagrams", turns: true },
  { id: "spelling-bee", name: "Spelling Bee", turns: false },
  { id: "word-search", name: "Word Search", turns: false },
  { id: "nd-scrabble", name: "Scrabble in 3D", turns: true },
] as const;

export type GameId = (typeof GAMES)[number]["id"];

export type GameOptions = {
  game: GameId;
  /** Names, for hot seat play in turn-based games; one name (or none) is solo */
  players: string[];
  /** wordle */
  length: number;
  /** boggle, word search, nd-scrabble */
  size?: number;
  /** boggle, in seconds; 0 for no limit */
  time: number;
  /** nd-scrabble */
  dimensions: number;
};

export const DEFAULT_OPTIONS: GameOptions = {
  game: "scrabble",
  players: [],
  length: 5,
  time: 180,
  dimensions: 3,
};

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
    throw new Error(
      `Couldn't load ${file} (${response.status}). Generate the corpus data with go/corpus first.`,
    );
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
  const size: Partial<Record<GameId, number>> = {
    boggle: 4,
    "nd-scrabble": 5,
    "word-search": 10,
  };
  return {
    game: opts.game,
    dictionary: DICTIONARY,
    tiles: TILES,
    answers: corpus.answers ? ANSWERS : undefined,
    length: opts.length,
    size: opts.size ?? size[opts.game],
    dimensions: opts.dimensions,
    words: 8,
    time: opts.time,
    "wwf-board": false,
  };
}

/** Creates a new game; every game gets its own copy of the tiles */
export function createGame(corpus: Corpus, opts: GameOptions): State {
  const players =
    TURN_BASED_GAMES.includes(opts.game) && opts.players.length > 1
      ? opts.players
      : undefined;
  return gameMaker(gameConfig(corpus, opts), corpus)(players);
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
        `The host plays with the ${kind} ${file}, which this page doesn't have`,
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
