import { Tile, TileSet } from "./TileSet";
import type { GameInfo } from "./games/types";
import type { ComputerPlayer } from "./computer/computer";

/** Label used for translation */
export type Label =
  | {
      key: string;
      opts?: Record<string, string>;
    }
  | string;

/** Store word categories just as numbers, can look up what they mean in the corpus */
export type WordCategory = number;
export type Word = {
  word: string;
  /** Category identifiers */
  categories?: number[];
};

export type Freq = {
  /** Total number of occurrences in the corpus */
  count: number;
  /** Fraction of the corpus */
  fraction: number;
};
/** Analysis of how frequently the given string appears in a corpus overall and at different frequencies within individual words */
export type UsageAnalysis = {
  value: string;
  /** Number of occurrences and percent of the corpus that is this value */
  overallFreq: Freq;
  /**
   * Array of frequencies of multiple occurrences
   * @example for corpus ["ee", "e"] and value "e", this would be
   * [{count: 2, fraction: 1.0}, {count: 1, fraction: 0.5}]
   * meaning "e" occurs at least once in every word,
   * and at least twice in half of the words
   */
  wordFreqs: Freq[];
};

export type Dictionary = {
  contains: (s: string) => boolean;
  /** Iterates over every word in the dictionary */
  allWords: () => Iterable<Word>;
  subDictionary: (predicate: (w: Word) => boolean) => Dictionary;
  categoryLabel: (cat: WordCategory) => Label | null;
};

export class Score {
  basePoints: number;
  multiplier: number;
  bonusPoints: number;

  constructor(s?: Partial<Score>) {
    this.basePoints = s?.basePoints ?? 0;
    this.multiplier = s?.multiplier ?? 1;
    this.bonusPoints = s?.bonusPoints ?? 0;
  }

  get value() {
    return this.basePoints * this.multiplier + this.bonusPoints;
  }

  addToBase = (amount: number) =>
    new Score({ ...this, basePoints: this.basePoints + amount });
  addToBonus = (amount: number) =>
    new Score({ ...this, bonusPoints: this.bonusPoints + amount });
  multiplyMultiplier = (amount: number) =>
    new Score({ ...this, multiplier: this.multiplier * amount });
}

export type RuleEvent =
  /** Thrown to validate prior to submission */
  | "validate"
  /** Thrown when the play areas are submitted */
  | "submit"
  /**
   * Thrown to calculate the score, one letter at a time.
   * The content will be the full selection to enable greater contextual knowledge,
   * but the score should only reflect the marginal change to the score incurred by the
   * last character in the list
   **/
  | "scoreByLetter"
  /** Thrown when a single character was selected */
  | "character"
  /** Thrown by game when a string of characters is selected */
  | "string";

export type Rule<EventType extends string, Id extends string> = {
  id: Id;
  handledEvents: Readonly<Set<EventType>>;
  label: Label;

  handle: (event: EventType, state: State, ...payload: string[]) => State;
};

export type Invalidity = {
  label: Label;
  /** If the state is invalid, the provided sections are marked invalid */
  invalidSectionIds?: string[];
};

export type Move = Move[] | TileMove | TileInsert;

export type TileMove = {
  action: // source tile is duplicated to destination, which is destroyed
  | "duplicate"
    // source tile is swapped with destination tile
    | "swap";
  source: Target;
  destination: Target;
};

export type TileInsert = {
  action: "insert";
  tile: Tile;
  destination: Target;
};

export type Target = {
  tile: Tile;
  tileSetName: string;
  index: number;
};

/** An option offered to the player, chosen by typing its (1-indexed) number */
export type Choice = {
  label: Label;
  /** The input that choosing this option is equivalent to typing */
  input: string;
};

/** A participant in a multiplayer game */
export type Player = {
  name: string;
  score: Score;
};

/** State of the Word Game is stored */
export type State = {
  tileSets: TileSet[];
  // eslint-disable-next-line  @typescript-eslint/no-explicit-any
  rules: Rule<any, string>[];
  dictionaries: Dictionary[];
  /** Time in epoch ms at which the state was last modified */
  lastModifiedTime: number;
  score: Score;
  invalidities: Invalidity[];
  moves?: Move[];
  previous?: State;
  /** Identifier of the game being played, e.g. "wordguess" */
  game?: string;
  /** What the game is and how it's played and shown, from its definition */
  info?: GameInfo;
  /** The day (YYYY-MM-DD) whose daily puzzle this is, if it's one */
  daily?: string;
  /**
   * For a puzzle from a set another player shared: which it is (from 1), of how many, and
   * when it's played (ISO times), before the next
   */
  shared?: { number: number; of: number; from: string; until: string };
  /** Informational messages produced by the last command (cleared before each command) */
  messages?: Label[];
  /**
   * Indices of tiles placed into each tile set (by name) during the current command,
   * so that validation and scoring rules know what was just played. Cleared before each command
   */
  staged?: Record<string, number[]>;
  /** Set once the game has finished, after which no further game commands are accepted */
  over?: boolean;
  /**
   * Players taking turns, for multiplayer games. When set, scores are tracked per player
   * (see rules/turns) rather than in `score`
   */
  players?: Player[];
  /** Index into `players` of whose turn it is */
  turn?: number;
  /**
   * Options offered by the last command instead of acting (e.g. where to place an
   * ambiguous word). Cleared before each command
   */
  choices?: Choice[];
  /**
   * Messages for every player, not just whoever made the last play (e.g. that someone
   * drew), for games with players at separate screens. Cleared before each command
   */
  announcements?: Label[];
  /**
   * Whether players play at the same time instead of taking turns (e.g. wordsnake). Then
   * `turn` is whoever is acting: it's set to the player making each play before it's applied
   */
  simultaneous?: boolean;
  /** For timed games, when the game ends, by the game clock (see `now` in clock.ts) */
  endsAt?: number;
  /**
   * Values the rules keep between commands (e.g. counters, words found so far). Kept in the
   * state rather than in rules, so commands that are rolled back, or tried out on a copy,
   * leave no trace. Values must be treated as immutable
   */
  vars?: Record<string, unknown>;
  /** How a computer plays the game (see computer/), from its components */
  computer?: ComputerPlayer;
};
