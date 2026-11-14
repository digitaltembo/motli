import { Dictionary, Score, State } from "../types";
import { Tile, TileSet } from "../TileSet";
import { commandRule, enterRule, submissionRule } from "../rules/events";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { realWord } from "../rules/validators/realWord";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import {
  addMessages,
  addValidationErrors,
  evaluateEvent,
  getTileSet,
  stage,
  getVar,
  setVar,
} from "../rules/utils";
import {
  advanceTurn,
  currentPlayer,
  finishGame,
  isMultiplayer,
  makePlayers,
  setScore,
} from "../rules/turns";

export type AnagramsOpts = {
  /** Minimum length of a word */
  minLength: number;
  /**
   * Names of the players taking turns, or how many players there are;
   * fewer than 2 means a solo game
   */
  players: string[] | number;
};

const WORD_PREFIX = "word:";
const isWordSet = (t: TileSet) => t.name.startsWith(WORD_PREFIX);

/**
 * Tries to spell `word` using all of the `base` tiles plus at least one tile from the pool
 * @returns the tiles in order, with the pool tiles that were used, or null if impossible
 */
export function spellFrom(
  word: string,
  base: Tile[],
  pool: Tile[],
): { tiles: Tile[]; fromPool: Tile[] } | null {
  const remainingBase = [...base];
  const remainingPool = pool.filter((t) => !t.empty);
  const tiles: Tile[] = [];
  const fromPool: Tile[] = [];
  for (const letter of word) {
    const baseIdx = remainingBase.findIndex((t) => t.values.includes(letter));
    if (baseIdx >= 0) {
      tiles.push(remainingBase.splice(baseIdx, 1)[0]);
      continue;
    }
    const poolIdx = remainingPool.findIndex((t) => t.values.includes(letter));
    if (poolIdx < 0) {
      return null;
    }
    const t = remainingPool.splice(poolIdx, 1)[0];
    tiles.push(t);
    fromPool.push(t);
  }
  if (remainingBase.length > 0 || fromPool.length === 0) {
    return null;
  }
  return { tiles, fromPool };
}

/**
 * Anagrams: tiles are flipped from the bag into a shared pool. Type a word to make it from
 * pool tiles, or to grow an existing word by rearranging it with at least one pool tile.
 * Growing a word must actually rearrange it: the old word can't appear intact in the new
 * one (so no just adding "s"). To grow a specific word, type "<new> <old>". Score is the
 * number of tiles in your words.
 *
 * Solo, tiles are flipped whenever you like (/flip, or an empty line).
 *
 * With multiple players, a tile is flipped at the start of each turn, and the current player
 * either claims a word (which can be stolen from any player, including themselves) or passes
 * (/pass, or an empty line). The game ends once the bag is empty and every player has passed
 * in a row, or on /end
 */
export function anagrams(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<AnagramsOpts> = {},
): State {
  const minLength = opts.minLength ?? 4;
  const players = makePlayers(opts.players);

  const bag = tiles.clone();
  bag.name = "bag";
  bag.shuffle();
  bag.display = { style: "bag", countOnly: true, title: "face down" };

  const pool = new TileSet("pool", [], [], {
    style: "hand",
    hideEmpty: true,
    title: "pool",
  });

  // consecutive passes are counted in the "passes" var, to end multiplayer games once nobody can go

  const flipTile = (s: State) => {
    const b = getTileSet(s, bag.name);
    const p = getTileSet(s, pool.name);
    if (b == null || p == null) {
      return addValidationErrors(s, { label: "invalid.invalidTileSet" });
    }
    const t = b.popIndex(b.tiles.length - 1);
    if (t == null) {
      return addValidationErrors(s, { label: "invalid.bagEmpty" });
    }
    p.add(t, true);
    return s;
  };

  const flip = (s: State) =>
    isMultiplayer(s)
      ? addValidationErrors(s, { label: "invalid.autoFlip" })
      : flipTile(s);

  const pass = (s: State) => {
    s = setVar(s, "passes", getVar(s, "passes", 0) + 1);
    return addMessages(s, {
      key: "message.passed",
      opts: { name: currentPlayer(s)?.name ?? "" },
    });
  };

  const form = enterRule({
    id: "formAnagram",
    label: "rules.formAnagram",
    handle: (s: State, rawWord?: string, rawTarget?: string) => {
      const word = rawWord?.toLowerCase() ?? "";
      const target = rawTarget?.toLowerCase();
      if (word === "") {
        return isMultiplayer(s) ? pass(s) : flipTile(s);
      }
      const p = getTileSet(s, pool.name);
      if (p == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (word.length < minLength) {
        return addValidationErrors(s, {
          label: { key: "invalid.tooShort", opts: { length: `${minLength}` } },
        });
      }

      // candidates in order of preference: the pool alone, then growing other players'
      // words, then your own (longest first)
      const me = isMultiplayer(s) ? (s.turn ?? 0) : undefined;
      const wordSets = s.tileSets
        .filter(isWordSet)
        .sort(
          (a, b) =>
            Number(a.owner === me) - Number(b.owner === me) ||
            b.length - a.length,
        );
      const sources: (TileSet | null)[] = target
        ? wordSets.filter((w) => w.word() === target)
        : [null, ...wordSets];
      if (target && sources.length === 0) {
        return addValidationErrors(s, {
          label: { key: "invalid.noSuchWord", opts: { word: target } },
        });
      }

      let rootIntact = false;
      for (const source of sources) {
        if (source && word.includes(source.word())) {
          rootIntact = true;
          continue;
        }
        const spelled = spellFrom(word, source?.tiles ?? [], p.tiles);
        if (spelled == null) {
          continue;
        }
        for (const t of spelled.fromPool) {
          p.popSpecific(t);
        }
        const wordCount = getVar(s, "wordCount", 0) + 1;
        s = setVar(s, "wordCount", wordCount);
        const name = `${WORD_PREFIX}${wordCount}`;
        const newSet = new TileSet(name, spelled.tiles, [], {
          style: "playArea",
          boxed: true,
          compact: true,
        });
        newSet.owner = me;
        s = {
          ...s,
          tileSets: [
            ...s.tileSets.filter((t) => t.name !== source?.name),
            newSet,
          ],
        };
        s = stage(s, name, ...spelled.tiles.map((_, i) => i));
        s = setVar(s, "passes", 0);
        if (source == null) {
          return s;
        }
        const victim =
          source.owner != null && source.owner !== me
            ? s.players?.[source.owner]?.name
            : undefined;
        return addMessages(
          s,
          victim
            ? {
                key: "message.stole",
                opts: {
                  name: currentPlayer(s)?.name ?? "",
                  victim,
                  from: source.word(),
                  to: word,
                },
              }
            : {
                key: "message.grew",
                opts: { from: source.word(), to: word },
              },
        );
      }
      return addValidationErrors(s, {
        label: rootIntact
          ? "invalid.mustRearrange"
          : { key: "invalid.cannotForm", opts: { word } },
      });
    },
  });

  /** Score is the number of tiles in each player's words */
  const tally = submissionRule({
    id: "anagramTally",
    label: "rules.anagramTally",
    handle: (s: State) => {
      const tilesOwnedBy = (owner?: number) =>
        s.tileSets
          .filter((t) => isWordSet(t) && t.owner === owner)
          .reduce((acc, t) => acc + t.length, 0);
      if (!s.players) {
        return setScore(s, new Score({ basePoints: tilesOwnedBy(undefined) }));
      }
      return s.players.reduce(
        (acc, _, i) =>
          setScore(acc, new Score({ basePoints: tilesOwnedBy(i) }), i),
        s,
      );
    },
  });

  /** In multiplayer, pass the turn and flip a tile for the next player (or end if everyone's stuck) */
  const nextTurn = submissionRule({
    id: "anagramNextTurn",
    label: "rules.anagramNextTurn",
    handle: (s: State) => {
      if (!isMultiplayer(s)) {
        return s;
      }
      const bagEmpty = getTileSet(s, bag.name)?.filledCount === 0;
      if (bagEmpty && getVar(s, "passes", 0) >= (s.players?.length ?? 1)) {
        return finishGame(s);
      }
      s = advanceTurn(s);
      return bagEmpty ? s : flipTile(s);
    },
  });

  const initial: State = {
    game: "anagrams",
    tileSets: [pool, bag],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    players,
    turn: players ? 0 : undefined,
    rules: [
      // on enter
      form,
      VALIDATE_ON_ENTER,

      // on validate
      realWord([
        (s) =>
          s.tileSets.find((t) => isWordSet(t) && s.staged?.[t.name] != null),
      ]),
      SUBMIT_IF_VALIDATED,

      // on submit
      tally,
      nextTurn,

      // commands
      commandRule("flip")({
        id: "flip",
        label: "rules.flip",
        handle: flip,
      }),
      commandRule("pass")({
        id: "pass",
        label: "rules.pass",
        // passing goes through the same submission as an empty line
        handle: (s: State) =>
          isMultiplayer(s)
            ? evaluateEvent(s, "enter", "")
            : addValidationErrors(s, { label: "invalid.soloPass" }),
      }),
      commandRule("end")({
        id: "end",
        label: "rules.end",
        handle: finishGame,
      }),
    ],
  };
  // the first player starts with a tile to look at
  return players ? flipTile(initial) : initial;
}
