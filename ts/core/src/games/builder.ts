import { Dictionary, Label, Player, Rule, Score, State } from "../types";
import { TileSet } from "../TileSet";
import { now } from "../clock";
import { commandRule, enterRule, submissionRule } from "../rules/events";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import { addMessages, announce, getVar, setVar } from "../rules/utils";
import {
  advanceTurn,
  isMultiplayer,
  makePlayers,
  standings,
} from "../rules/turns";
import { GameDefinition, GameInfo, GameUi, Section } from "./types";
import { ComputerPlayer, MoveFinder } from "../computer/computer";

/** Where a line of the instructions goes */
export type HelpSection = "table" | "rules" | "end" | "multiplayer";

/** The loaded files a game is made from */
export type GameData = {
  dictionary: Dictionary;
  /** The bag; copied for each game, since games draw from it */
  tiles?: TileSet;
  /** Common words, for picking puzzles and answers (the main dictionary if not given) */
  answers?: Dictionary;
};

export type BuildOpts = {
  /** Names of the players, or how many there are; fewer than 2 is a game alone */
  players?: string[] | number;
  /** Clock, for testing; the shared game clock by default */
  clock?: () => number;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRule = Rule<any, string>;

/**
 * When a rule runs, relative to the others:
 * - first: before anything else when a play is entered (e.g. checking the clock)
 * - enter: making the play (placing tiles, tracing a word...)
 * - check: checking the play is allowed (on entering it, or before it's submitted, when the
 *   game submits plays some other way, like wordrush' /draw)
 * - validate: checking it's allowed, before it's submitted
 * - submit: scoring it, drawing tiles and the like
 * - after: once it's been submitted, e.g. checking whether the game is over
 */
type Phase = "first" | "enter" | "check" | "validate" | "submit" | "after";

type Help = { section: HelpSection; text: string };

/**
 * Assembles a game from its components. Each component adds its tile sets and rules, and
 * hooks into what's shared between them: taking turns, the words found so far, and how the
 * game finishes. Components can also offer each other values (e.g. the letters of a puzzle)
 */
export class GameBuilder {
  readonly definition: GameDefinition;
  readonly data: GameData;
  readonly players?: Player[];
  readonly clock: () => number;
  tileSets: TileSet[] = [];
  vars: Record<string, unknown> = {};
  /** Whether entering a play checks and submits it at once (rather than with a command) */
  validateOnEnter = true;
  /** For timed games, when the game ends */
  endsAt?: number;
  ui: GameUi = {
    mode: "spell",
    singleUse: false,
    tileScores: false,
    emptyEnter: false,
    bonusLabels: {},
  };
  /** What to tell a player who finishes alone, instead of their score */
  summary?: (s: State) => Label[];
  /** Whether the words each player finds are kept (see `found`) */
  tracksWords = false;
  /** The section of the definition whose component is being built */
  building?: Section;
  /**
   * How the make component checks that the words a play forms are real (e.g. every word
   * crossing a board), for the real-words check; otherwise each played word is looked up
   */
  realWordsRule?: AnyRule;

  private rules: Record<Phase, AnyRule[]> = {
    first: [],
    enter: [],
    check: [],
    validate: [],
    submit: [],
    after: [],
  };
  private commands: AnyRule[] = [];
  private finishHooks: ((s: State) => State)[] = [];
  private turnStartHooks: ((s: State) => State)[] = [];
  private afterPlayChecks: ((s: State) => State)[] = [];
  private idleChecks: ((s: State) => State)[] = [];
  private finalizers: (() => void)[] = [];
  private initializers: ((s: State) => State)[] = [];
  private services = new Map<string, unknown>();
  private help: Help[] = [];
  private commandHelp: {
    usage: string;
    doc: string;
    section?: Section;
  }[] = [];
  private playedWords?: (s: State) => string[];
  private computer: ComputerPlayer = { otherwise: [] };

  constructor(definition: GameDefinition, data: GameData, opts: BuildOpts) {
    this.definition = definition;
    this.data = data;
    this.clock = opts.clock ?? now;
    const { max } = definition.players;
    const count =
      typeof opts.players === "number"
        ? opts.players
        : (opts.players?.length ?? 0);
    if (count > max && count > 1) {
      throw new Error(
        max > 1
          ? `${definition.name} is for at most ${max} players`
          : `${definition.name} is played alone`,
      );
    }
    this.players = max > 1 ? makePlayers(opts.players) : undefined;
  }

  get multiplayer() {
    return (this.players?.length ?? 0) > 1;
  }

  /** How several players play: in rotation, or all at once */
  get order() {
    return this.definition.turns.order;
  }

  /** Whether players take turns (in a game with several players) */
  get takesTurns() {
    return this.multiplayer && this.order === "rotate";
  }

  /** Whether players play at once, each at their own screen */
  get simultaneous() {
    return this.multiplayer && this.order === "together";
  }

  /** Whether the game can be played taking turns (whether or not this one is) */
  get takesTurnsAtAll() {
    return this.definition.players.max > 1 && this.order === "rotate";
  }

  /** A fresh copy of the tile set the game is played with */
  tiles(): TileSet {
    if (!this.data.tiles) {
      throw new Error("A tile set must be provided to play");
    }
    return this.data.tiles.clone();
  }

  get dictionary() {
    return this.data.dictionary;
  }

  /** Common words to pick puzzles from, or the main dictionary */
  get answers() {
    return this.data.answers ?? this.data.dictionary;
  }

  addTileSet(...sets: TileSet[]) {
    this.tileSets.push(...sets);
  }

  /** A tile set added by an earlier component (or one per player, named `<name>:<player>`) */
  tileSet(name: string): TileSet {
    const set = this.tileSets.find(
      (t) => t.name === name || t.name === `${name}:0`,
    );
    if (set == null) {
      throw new Error(
        `${this.definition.id}: there's no tile set named "${name}" (is the component making it listed first?)`,
      );
    }
    return set;
  }

  /** Whether a tile set exists, by name */
  hasTileSet(name: string) {
    return this.tileSets.some((t) => t.name === name || t.name === `${name}:0`);
  }

  rule(phase: Phase, ...rules: AnyRule[]) {
    this.rules[phase].push(...rules);
  }

  /**
   * A command players can type as /<name>, documented in the instructions. The handler
   * gets the words typed after it
   */
  command(
    name: string,
    help: { usage?: string; doc: string },
    handle: (s: State, ...args: string[]) => State,
  ) {
    this.commands.push(
      commandRule(name)({ id: name, label: `rules.${name}`, handle }),
    );
    this.commandHelp.push({
      usage: `/${name}${help.usage ? ` ${help.usage}` : ""}`,
      doc: help.doc,
      section: this.building,
    });
  }

  /** Adds a line to the instructions, under the section's heading */
  describe(section: HelpSection, text: string) {
    this.help.push({ section, text });
  }

  /** The rules that check plays, so far (e.g. for working out where a word can go) */
  checkRules(): AnyRule[] {
    return [...this.rules.check];
  }

  /** Offers a value to other components, e.g. a puzzle's letters */
  provide(key: string, value: unknown) {
    this.services.set(key, value);
  }

  /** A value another component offers; call it once the game's running, or in a finalizer */
  service<T>(key: string, by: string): T {
    if (!this.services.has(key)) {
      throw new Error(
        `${this.definition.id}: ${by} needs a component that provides ${key}`,
      );
    }
    return this.services.get(key) as T;
  }

  hasService(key: string) {
    return this.services.has(key);
  }

  /** Runs once every component has been added, e.g. to use what later components provide */
  onFinalize(fn: () => void) {
    this.finalizers.push(fn);
  }

  /** Changes the starting state, once it's made */
  initially(fn: (s: State) => State) {
    this.initializers.push(fn);
  }

  /** Runs as the game finishes, before the final scores are announced */
  onFinish(hook: (s: State) => State) {
    this.finishHooks.push(hook);
  }

  /** Runs as each player's turn begins (turn-based games) */
  onTurnStart(hook: (s: State) => State) {
    this.turnStartHooks.push(hook);
  }

  /** Runs after every successful play, e.g. to end the game once the tiles run out */
  afterPlay(check: (s: State) => State) {
    this.afterPlayChecks.push(check);
  }

  /** Runs after every turn that wasn't a play (passes and swaps) */
  afterIdleTurn(check: (s: State) => State) {
    this.idleChecks.push(check);
  }

  /** Says how to tell what words a play made, for components that track or score words */
  setPlayedWords(fn: (s: State) => string[]) {
    this.playedWords = fn;
  }

  /**
   * Says how a computer finds plays, for the make component (or a later one, refining how
   * plays are chosen, e.g. wordrush' drawing)
   */
  computerPlays(finder: MoveFinder) {
    this.computer.plays = finder;
  }

  /** How a computer finds plays so far, for components refining it */
  computerPlaysSoFar(): MoveFinder | undefined {
    return this.computer.plays;
  }

  /** Something a computer can do when no play is allowed (e.g. swapping or passing) */
  computerOtherwise(finder: MoveFinder) {
    this.computer.otherwise.push(finder);
  }

  /** The words the play being made formed */
  played(s: State): string[] {
    if (!this.playedWords) {
      throw new Error(
        `${this.definition.id}: no component says what words a play makes`,
      );
    }
    return this.playedWords(s);
  }

  /** Words found by a player (by default, whoever is playing) */
  found(s: State, player = isMultiplayer(s) ? (s.turn ?? 0) : undefined) {
    return getVar<string[]>(s, foundKey(player), []);
  }

  /** Ends the game: runs the finishing hooks, then announces the scores */
  finish = (s: State): State => {
    for (const hook of this.finishHooks) {
      s = hook(s);
    }
    s = { ...s, over: true };
    if (isMultiplayer(s)) {
      return this.simultaneous
        ? announce(s, standings(s))
        : addMessages(s, standings(s));
    }
    if (this.summary) {
      return addMessages(s, ...this.summary(s));
    }
    if (this.tracksWords) {
      return addMessages(s, {
        key: "message.wordSnakeOver",
        opts: { score: `${s.score.value}`, count: `${this.found(s).length}` },
      });
    }
    return addMessages(s, {
      key: "message.gameOver",
      opts: { score: `${s.score.value}` },
    });
  };

  /** Ends a turn that wasn't a play (a pass or a swap), passing it on */
  endTurn = (s: State): State => {
    s = setVar(s, "idle", getVar(s, "idle", 0) + 1);
    for (const check of this.idleChecks) {
      s = check(s);
      if (s.over) {
        return s;
      }
    }
    return this.nextTurn(s);
  };

  private nextTurn(s: State): State {
    if (!this.takesTurns) {
      return s;
    }
    s = advanceTurn(s);
    for (const hook of this.turnStartHooks) {
      s = hook(s);
    }
    return s;
  }

  /** The game, ready to play */
  build(): State {
    this.finalizers.forEach((f) => f());
    const r = this.rules;
    const checks = this.validateOnEnter
      ? []
      : r.check.map((rule) =>
          // without validating on enter, plays are checked as they're made
          enterRule({
            id: `${rule.id}OnEnter`,
            label: rule.label,
            handle: (s: State) =>
              Object.values(s.staged ?? {}).some((i) => i.length > 0)
                ? rule.handle("validate", s)
                : s,
          }),
        );
    const submits =
      r.submit.length + r.after.length + this.afterPlayChecks.length > 0 ||
      this.tracksWords ||
      this.order === "rotate";
    const rules: AnyRule[] = [
      ...r.first,
      ...r.enter,
      ...checks,
      ...(this.validateOnEnter ? [VALIDATE_ON_ENTER, ...r.check] : []),
      ...r.validate,
      ...(submits ? [SUBMIT_IF_VALIDATED] : []),
      ...(this.tracksWords ? [this.recordWords()] : []),
      ...r.submit,
      ...r.after,
      this.afterPlayRule(),
      ...this.commands,
    ];
    let state: State = {
      game: this.definition.id,
      info: this.info(),
      tileSets: this.tileSets,
      dictionaries: [this.data.dictionary],
      lastModifiedTime: Date.now(),
      invalidities: [],
      score: new Score(),
      players: this.players,
      turn: this.players ? 0 : undefined,
      simultaneous: this.simultaneous || undefined,
      endsAt: this.endsAt,
      vars: Object.keys(this.vars).length ? this.vars : undefined,
      rules,
      computer: this.computer.plays ? this.computer : undefined,
    };
    for (const init of this.initializers) {
      state = init(state);
    }
    return state;
  }

  /** Keeps each word played in the list of words its player has found */
  private recordWords() {
    return submissionRule({
      id: "recordWords",
      label: "rules.recordWords",
      handle: (s: State) => {
        const player = isMultiplayer(s) ? (s.turn ?? 0) : undefined;
        return setVar(s, foundKey(player), [
          ...this.found(s, player),
          ...this.played(s),
        ]);
      },
    });
  }

  /**
   * After a play: checks whether the game's over, and passes the turn on. A submission
   * without a play (e.g. an empty line, to pass) is an idle turn
   */
  private afterPlayRule() {
    return submissionRule({
      id: "afterPlay",
      label: "rules.afterPlay",
      handle: (s: State) => {
        const played = Object.values(s.staged ?? {}).some((i) => i.length > 0);
        if (!played && this.takesTurns) {
          return this.endTurn(s);
        }
        if (getVar(s, "idle", 0) !== 0) {
          s = setVar(s, "idle", 0);
        }
        for (const check of this.afterPlayChecks) {
          s = check(s);
          if (s.over) {
            return s;
          }
        }
        return this.nextTurn(s);
      },
    });
  }

  private info(): GameInfo {
    const d = this.definition;
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      instructions: d.instructions ?? this.instructions(),
      players: d.players,
      order: d.turns.order,
      ui: this.ui,
    };
  }

  /** How to play, from what the components said about themselves */
  private instructions() {
    const d = this.definition;
    const lines = (section: Help["section"]) =>
      this.help.filter((h) => h.section === section).map((h) => h.text);
    const parts: string[] = [d.description];
    const play = [...lines("table"), ...lines("rules")];
    if (play.length) {
      parts.push(play.join("\n"));
    }
    const end = lines("end");
    if (end.length) {
      parts.push(end.join("\n"));
    }
    const commands = (
      heading: string,
      list: { usage: string; doc: string }[],
    ) => {
      if (list.length) {
        const width = Math.max(...list.map((c) => c.usage.length));
        parts.push(
          [
            heading,
            ...list.map((c) => `  ${c.usage.padEnd(width)}   ${c.doc}`),
          ].join("\n"),
        );
      }
    };
    commands(
      this.takesTurnsAtAll
        ? "Instead of playing, on your turn:"
        : "Instead of playing:",
      this.commandHelp.filter((c) => c.section === "instead"),
    );
    commands(
      "Any time:",
      this.commandHelp.filter((c) => c.section !== "instead"),
    );
    if (d.players.max > 1) {
      const together =
        d.turns.order === "rotate"
          ? `Up to ${d.players.max} players take turns.`
          : `Up to ${d.players.max} players play at once online, each at their own screen.`;
      parts.push([together, ...lines("multiplayer")].join(" "));
    }
    if (d.notes) {
      parts.push(d.notes.trim());
    }
    return parts.join("\n\n");
  }
}

function foundKey(player?: number) {
  return player == null ? "found" : `found:${player}`;
}
