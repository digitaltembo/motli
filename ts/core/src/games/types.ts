import type { GameBuilder } from "./builder";

/**
 * A game, as written in its YAML file: what it's called, who can play, the settings players
 * can choose, what's on the table, when players take turns and what a turn consists of, and
 * how the game ends. Each part lists the components it's made of, with their parameters
 */
/**
 * The version of the game file format (what can be in a game's YAML) this code reads. It
 * goes up when a change would stop existing game files working, or files using something
 * new wouldn't work with older code
 */
export const GAME_SCHEMA_VERSION = 1;

export type GameDefinition = {
  /** The version of the game file format the game is written in (GAME_SCHEMA_VERSION) */
  schema: number;
  /** Identifier, e.g. "gridwords"; the file's name without .yaml */
  id: string;
  name: string;
  /** One or two sentences on what the game is */
  description: string;
  players: PlayerSpec;
  /** Settings players choose when starting a game, used in parameters as `$name` */
  options: Record<string, OptionSpec>;
  /** The tiles and boards set out before play */
  table: Components;
  /** When players play */
  turns: TurnsSpec;
  /** What a turn consists of */
  turn: TurnSpec;
  /** What players can do at any time, without using up their turn (e.g. /shuffle) */
  anytime: Components;
  /** How the game ends (beyond running out of things to do) */
  end: Components;
  /** How to play, replacing the instructions derived from the components */
  instructions?: string;
  /** Extra lines added to the derived instructions */
  notes?: string;
  /**
   * Whether the game has a daily puzzle: the same for everyone on a given day and settings,
   * because its randomness is seeded by the date and the settings chosen
   */
  daily?: boolean;
};

export type PlayerSpec = {
  /** Fewest players (1: can be played alone) */
  min: number;
  /** Most players (1: only alone) */
  max: number;
};

export type TurnsSpec = {
  /**
   * How several players play:
   * - rotate: one after another, each taking a turn (on one screen, or online)
   * - together: everyone at once, each at their own screen (online), as fast as they can
   */
  order: "rotate" | "together";
  /** What happens as each player's turn starts (when taking turns) */
  start: Components;
};

export type TurnSpec = {
  /** Playing a word */
  play: PlaySpec;
  /** What a player can do instead of playing, using up their turn (e.g. swap, pass) */
  instead: Components;
};

/** The parts of a play, in the order they happen */
export type PlaySpec = {
  /** How the word is made: exactly one component */
  make: Components;
  /** What it must satisfy */
  check: Components;
  /** How it scores */
  score: Components;
  /** What follows it (e.g. refilling the rack) */
  then: Components;
  /**
   * How plays are committed: by default each play is checked and scored as it's entered;
   * a commit component holds plays until something else (e.g. /draw) commits them
   */
  commit: Components;
};

/** Where components go in a definition: a section, and its path in the YAML */
export const SECTIONS = [
  { section: "table", path: ["table"] },
  { section: "start", path: ["turns", "start"] },
  { section: "make", path: ["turn", "play", "make"] },
  { section: "check", path: ["turn", "play", "check"] },
  { section: "score", path: ["turn", "play", "score"] },
  { section: "then", path: ["turn", "play", "then"] },
  { section: "commit", path: ["turn", "play", "commit"] },
  { section: "instead", path: ["turn", "instead"] },
  { section: "anytime", path: ["anytime"] },
  { section: "end", path: ["end"] },
] as const;
export type Section = (typeof SECTIONS)[number]["section"];

/** The components in a section of a definition */
export function sectionOf(def: GameDefinition, section: Section): Components {
  const path = SECTIONS.find((s) => s.section === section)!.path;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return path.reduce((at: any, key) => at?.[key], def) ?? {};
}

export type OptionSpec = {
  /** Shown next to the setting */
  label: string;
  /** Longer explanation, for command line help */
  description?: string;
  default: number | boolean | string;
  /** For numbers */
  min?: number;
  max?: number;
  step?: number;
  /** For settings picked from a list */
  choices?: string[];
  /**
   * Defaults that depend on another option's value, by option, then by its value: a number,
   * a range (3-5, or 3+ for 3 and up) or a choice, e.g. { dimensions: { "3+": 5 } }
   */
  "default-for"?: Record<string, Record<string, number | boolean | string>>;
};

/**
 * Components by key, in order. The key names the component, unless it says which one it
 * `use`s (so a component can appear twice under different keys)
 */
export type Components = Record<string, ComponentParams>;
export type ComponentParams = Record<string, unknown> & { use?: string };

/** A parameter a component takes, for checking definitions and documenting them */
export type ParamSpec = {
  type:
    | "number"
    | "boolean"
    | "string"
    | "strings"
    | "choice"
    /** Anything; checked by the component */
    | "any";
  /** Used when the parameter isn't given; parameters without one must be given */
  default?: unknown;
  choices?: readonly string[];
  /** What the parameter does */
  doc: string;
};

/** A parameterizable piece of a game: some tiles, a rule, a way to end, or a command */
export type Component<P = Record<string, unknown>> = {
  name: string;
  /** The section of a definition it goes in */
  section: Section;
  /** What it does, for documentation */
  doc: string;
  params: Record<keyof P & string, ParamSpec>;
  /** Adds the component to the game being built */
  build: (params: P, game: GameBuilder) => void;
  /**
   * For components that pick what's otherwise random (e.g. the secret word): the parameter
   * players can set it with instead, when they write puzzles for others to play
   */
  setBy?: SetBy<P>;
};

/** How a puzzle written by a player sets a component (see Component.setBy) */
export type SetBy<P = Record<string, unknown>> = {
  /**
   * How a puzzle is written, for asking players to write them:
   * - words: a line of words, separated by spaces or commas
   * - letters: a line of letters
   * - words and grid: a line of words, then the grid's letters, a row to a line. Puzzles
   *   that take several lines are separated by blank lines
   */
  kind: "words" | "letters" | "words and grid";
  /** The parameters a puzzle sets, from what was written (in lower case) */
  read: (text: string) => PuzzleParams<P>;
  /** The words in a puzzle, which must be real words */
  words?: (set: PuzzleParams<P>) => string[];
  /** What's wrong with a puzzle, given the component's parameters in the game, if anything */
  check?: (set: PuzzleParams<P>, params: P) => string | undefined;
};

/** The parameters a puzzle sets */
export type PuzzleParams<P> = { [K in keyof P]?: NonNullable<P[K]> };

/** Words written in a puzzle, separated by spaces or commas */
export const wordsIn = (text: string) => text.split(/[\s,]+/).filter(Boolean);
/** Letters written in a puzzle, leaving out spaces and commas */
export const lettersIn = (text: string) => text.replace(/[\s,]/g, "");

/** How surfaces should present a game, as worked out from its components */
export type GameUi = {
  /**
   * How it's played with a pointer:
   * - place: drag tiles from a rack onto the board
   * - spell: tap or swipe tiles to spell a word
   * - select: press a word's first letter and release on its last
   */
  mode: "place" | "spell" | "select";
  /**
   * For words placed on a 2d board, the lines they run along, if not just across and down
   * (e.g. diagonally), in the order positions number them
   */
  lines?: string[];
  /** For words traced through adjacent tiles: how tiles connect */
  trace?: { diagonals: boolean; reuse: boolean };
  /** Whether each tile can be used once per word (so spelling with it again takes it back) */
  singleUse: boolean;
  /** Whether tiles show their letter scores */
  tileScores: boolean;
  /** Whether entering an empty line means something (e.g. passing) */
  emptyEnter: boolean;
  /** Labels for bonus cells by their color number, e.g. {1: "DL"} */
  bonusLabels: Record<number, string>;
  /**
   * The tile set listing words to find (word search), if any: selecting one that isn't
   * marked found yet plays it without having to enter it
   */
  findList?: string;
};

/** What a game is, kept in its state for surfaces to show */
export type GameInfo = {
  id: string;
  name: string;
  description: string;
  /** How to play, as plain text */
  instructions: string;
  players: PlayerSpec;
  order: TurnsSpec["order"];
  ui: GameUi;
};
