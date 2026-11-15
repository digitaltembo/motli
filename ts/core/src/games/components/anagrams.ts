import { Score, State } from "../../types";
import { Tile, TileSet } from "../../TileSet";
import { enterRule, submissionRule } from "../../rules/events";
import { realWord } from "../../rules/validators/realWord";
import {
  addMessages,
  addValidationErrors,
  getTileSet,
  getVar,
  setVar,
  stage,
} from "../../rules/utils";
import { currentPlayer, isMultiplayer, setScore } from "../../rules/turns";
import { component } from "./table";
import { anagramPlays } from "../../computer/finders";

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

/** Turns the last tile of one set face up into another, or explains why it can't */
function flipTile(from: string, to: string) {
  return (s: State) => {
    const b = getTileSet(s, from);
    const pool = getTileSet(s, to);
    if (b == null || pool == null) {
      return addValidationErrors(s, { label: "invalid.invalidTileSet" });
    }
    const t = b.popIndex(b.tiles.length - 1);
    if (t == null) {
      return addValidationErrors(s, { label: "invalid.bagEmpty" });
    }
    pool.add(t, true);
    return s;
  };
}

export const flipEachTurn = component<{ from: string; to: string }>({
  name: "flip",
  section: "start",
  doc: "As each turn starts, a tile is turned face up from the bag into the pool",
  params: {
    from: { type: "string", default: "bag", doc: "Face down tiles" },
    to: { type: "string", default: "pool", doc: "Where they're flipped to" },
  },
  build: (p, g) => {
    if (!g.takesTurns) {
      return;
    }
    const flip = flipTile(p.from, p.to);
    g.provide("autoFlip", true);
    g.initially(flip);
    g.onTurnStart((s) =>
      getTileSet(s, p.from)?.filledCount === 0 ? s : flip(s),
    );
    g.describe("multiplayer", "A tile is flipped at the start of each turn.");
  },
});

export const flipCommand = component<{ from: string; to: string }>({
  name: "flip",
  section: "anytime",
  doc: "/flip (or an empty line): turn a tile face up from the bag into the pool, unless tiles are flipped as each turn starts",
  params: {
    from: { type: "string", default: "bag", doc: "Face down tiles" },
    to: { type: "string", default: "pool", doc: "Where they're flipped to" },
  },
  build: (p, g) => {
    const flip = flipTile(p.from, p.to);
    const auto = () => g.hasService("autoFlip");
    g.provide("flip", (s: State) =>
      auto() ? addValidationErrors(s, { label: "invalid.autoFlip" }) : flip(s),
    );
    g.command(
      "flip",
      {
        doc: auto()
          ? "(tiles are flipped for you as each turn starts)"
          : "flip a tile into the pool (an empty line does too)",
      },
      (s) =>
        auto()
          ? addValidationErrors(s, { label: "invalid.autoFlip" })
          : flip(s),
    );
    g.computerOtherwise(() => (auto() ? [] : [{ input: "/flip" }]));
    g.ui.emptyEnter = true;
  },
});

export const anagram = component<{
  pool: string;
  steal: boolean;
}>({
  name: "anagram",
  section: "make",
  doc: "Claim a word made from pool tiles, or grow a word already claimed by rearranging it with pool tiles, as '<word> [<word it grows>]'",
  params: {
    pool: { type: "string", default: "pool", doc: "The face up tiles" },
    steal: {
      type: "boolean",
      default: true,
      doc: "Whether other players' words can be grown (stolen), not just your own",
    },
  },
  build: (p, g) => {
    const form = enterRule({
      id: "formAnagram",
      label: "rules.formAnagram",
      handle: (s: State, rawWord?: string, rawTarget?: string) => {
        const word = rawWord?.toLowerCase() ?? "";
        const target = rawTarget?.toLowerCase();
        if (word === "") {
          // an empty line passes, or alone, flips a tile
          if (isMultiplayer(s)) {
            return addMessages(s, {
              key: "message.passed",
              opts: { name: currentPlayer(s)?.name ?? "" },
            });
          }
          return g.hasService("flip")
            ? g.service<(s: State) => State>("flip", "anagram")(s)
            : s;
        }
        const pool = getTileSet(s, p.pool);
        if (pool == null) {
          return addValidationErrors(s, { label: "invalid.invalidTileSet" });
        }
        const me = isMultiplayer(s) ? (s.turn ?? 0) : undefined;
        const wordSets = s.tileSets
          .filter(isWordSet)
          .filter((w) => p.steal || w.owner === me)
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
          const spelled = spellFrom(word, source?.tiles ?? [], pool.tiles);
          if (spelled == null) {
            continue;
          }
          for (const t of spelled.fromPool) {
            pool.popSpecific(t);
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
    const played = (s: State) =>
      s.tileSets.find((t) => isWordSet(t) && s.staged?.[t.name] != null);
    g.setPlayedWords((s) => {
      const w = played(s)?.word();
      return w ? [w] : [];
    });
    g.rule("enter", form);
    g.onFinalize(() => {
      const minLength = g.hasService("minLength")
        ? g.service<number>("minLength", "computer")
        : undefined;
      g.computerPlays((s) => {
        const me = isMultiplayer(s) ? (s.turn ?? 0) : undefined;
        const words = s.tileSets
          .filter(isWordSet)
          .filter((w) => p.steal || w.owner === me);
        return anagramPlays(s, p.pool, words, me, minLength);
      });
    });
    g.realWordsRule = realWord([played]);
    g.ui.singleUse = true;
    g.ui.tileScores = true;
    g.ui.emptyEnter = true;
    g.describe(
      "rules",
      [
        `Type a word to make it from pool tiles, or to grow ${p.steal ? "a" : "one of your"} word${p.steal ? "" : "s"} by rearranging it with at least one pool tile (adding letters to the ends doesn't count).`,
        "Type '<new> <old>' to grow a specific word.",
      ].join("\n"),
    );
    if (p.steal) {
      g.describe(
        "multiplayer",
        "Claim one word a turn (stealing from anyone, by rearranging their word with pool tiles), or pass with an empty line or /pass.",
      );
    }
  },
});

export const tilesOwned = component<Record<string, never>>({
  name: "tiles-owned",
  section: "score",
  doc: "Each player's score is the number of tiles in the words they hold",
  params: {},
  build: (_, g) => {
    g.rule(
      "submit",
      submissionRule({
        id: "anagramTally",
        label: "rules.anagramTally",
        handle: (s: State) => {
          const tilesOwnedBy = (owner?: number) =>
            s.tileSets
              .filter((t) => isWordSet(t) && t.owner === owner)
              .reduce((acc, t) => acc + t.length, 0);
          if (!s.players) {
            return setScore(
              s,
              new Score({ basePoints: tilesOwnedBy(undefined) }),
            );
          }
          return s.players.reduce(
            (acc, _, i) =>
              setScore(acc, new Score({ basePoints: tilesOwnedBy(i) }), i),
            s,
          );
        },
      }),
    );
    g.describe("rules", "Your score is the number of tiles in your words.");
  },
});
