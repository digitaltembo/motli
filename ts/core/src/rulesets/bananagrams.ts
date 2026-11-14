import { Dictionary, Score, State } from "../types";
import { Tile, TileSet } from "../TileSet";
import { commandRule, enterRule, submissionRule } from "../rules/events";
import { placeWord } from "../rules/grid/placeWord";
import {
  requireEmpty,
  stagedConnected,
  stagedWordsValid,
  wholeGridValid,
} from "../rules/grid/validators";
import { takeFromHand } from "../rules/grid/handRules";
import { parsePosition, step } from "../rules/grid/coords";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import { shuffleTiles } from "../rules/commands/shuffleTiles";
import {
  addMessages,
  addValidationErrors,
  announce,
  evaluateEvent,
  getTileSet,
} from "../rules/utils";
import {
  addScore,
  currentPlayer,
  currentPlayers,
  isMultiplayer,
  makePlayers,
  perPlayerName,
} from "../rules/turns";
import { now } from "../clock";

export type BananagramsOpts = {
  /** Number of tiles drawn at the start */
  handSize: number;
  /** Width and height of the grid (at most 26, since columns are lettered) */
  gridSize: number;
  /** Number of tiles drawn when dumping a tile */
  dumpCost: number;
  /**
   * Names of the players, or how many there are, for games played at the same time on
   * separate screens: each builds their own grid, drawing from one bunch
   */
  players: string[] | number;
};

/** Standard hand sizes: fewer tiles each with more players */
function defaultHandSize(players: number) {
  return players <= 4 ? 21 : players <= 6 ? 15 : 11;
}

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

/**
 * Solo bananagrams: build a connected grid of words from your hand with "<word> [position]".
 * Without a position, the first word goes in the center, and later words go wherever they
 * fit (offering choices if there are several). Tiles can be taken back into the hand with
 * /lift, which may leave the grid broken for a moment, but every play must leave the whole
 * grid connected and made of real words, so nothing lifted leaves fragments behind.
 * Each successful peel draws another tile, and peeling with an empty bag wins.
 *
 * With several players, everyone plays at once on their own grid. A peel makes every player
 * draw a tile, and the first to peel when the bunch has fewer tiles than there are players wins
 */
export function bananagrams(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<BananagramsOpts> = {},
): State {
  const players = makePlayers(opts.players);
  const handSize = opts.handSize ?? defaultHandSize(players?.length ?? 1);
  const gridSize = Math.min(opts.gridSize ?? 26, 26);
  const dumpCost = opts.dumpCost ?? 3;

  const bag = tiles.clone();
  bag.name = "bag";
  bag.display = { style: "bag", countOnly: true, title: "bunch" };

  const owners = players ? players.map((_, i) => i) : [undefined];
  const hands = owners.map((owner) => {
    const h = new TileSet(perPlayerName("hand", owner), [], [], {
      style: "hand",
      hideEmpty: true,
      sorted: true,
      title: "hand",
      private: owner != null,
    });
    h.owner = owner;
    bag.drawInto(h, handSize);
    return h;
  });
  const grids = owners.map((owner) => {
    const g = TileSet.empty(perPlayerName("grid", owner), gridSize * gridSize);
    g.dimensions = [gridSize];
    g.owner = owner;
    g.display = {
      style: "playArea",
      crop: true,
      coordinates: true,
      title: "grid",
      private: owner != null,
    };
    return g;
  });
  // the acting player's
  const hand = currentPlayers("hand");
  const grid = currentPlayers("grid");

  const center = grids[0].indexOf(
    Math.floor(gridSize / 2),
    Math.floor(gridSize / 2),
  );
  const startTime = now();

  /** After a play, the whole grid must be connected real words: no fragments left behind */
  const wholeGrid = wholeGridValid(grid);
  const gridIntact = enterRule({
    id: "gridIntact",
    label: "rules.gridIntact",
    handle: (s: State) => {
      const g = getTileSet(s, grid);
      // nothing was placed (e.g. choices are being offered instead)
      if (g == null || (s.staged?.[g.name] ?? []).length === 0) {
        return s;
      }
      return wholeGrid.handle("validate", s);
    },
  });

  /** /lift <position> [count]: return tiles from the grid to the hand */
  const lift = commandRule("lift")({
    id: "lift",
    label: "rules.lift",
    handle: (s: State, notation?: string, countArg?: string) => {
      const g = getTileSet(s, grid);
      const h = getTileSet(s, hand);
      const position = notation ? parsePosition(notation) : null;
      const count = countArg ? parseInt(countArg, 10) : 1;
      if (g == null || h == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (position == null || !(count > 0)) {
        return addValidationErrors(s, { label: "invalid.liftFormat" });
      }
      const [dRow, dCol] = step(position.direction);
      let lifted = 0;
      for (let i = 0; i < count; i++) {
        const index = g.indexOf(
          position.row + dRow * i,
          position.col + dCol * i,
        );
        if (index < 0 || g.tiles[index].empty) {
          continue;
        }
        h.add(g.swapIn(Tile.empty(), index), true);
        lifted++;
      }
      if (lifted === 0) {
        return addValidationErrors(s, { label: "invalid.nothingToLift" });
      }
      return s;
    },
  });

  /** /dump <letter>: put a tile back in the bunch, drawing extra tiles in exchange */
  const dump = commandRule("dump")({
    id: "dump",
    label: "rules.dump",
    handle: (s: State, letterArg?: string) => {
      const b = getTileSet(s, bag.name);
      const h = getTileSet(s, hand);
      const letter = letterArg?.toLowerCase();
      if (b == null || h == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (!letter) {
        return addValidationErrors(s, { label: "invalid.dumpFormat" });
      }
      if (b.filledCount < dumpCost) {
        return addValidationErrors(s, { label: "invalid.bagTooSmall" });
      }
      const tile = takeFromHand(s, hand, letter);
      if (tile == null) {
        return addValidationErrors(s, {
          label: { key: "invalid.notInHand", opts: { letter } },
        });
      }
      const drawn = b.drawInto(h, dumpCost);
      b.add(tile);
      s = addMessages(s, {
        key: "message.drew",
        opts: { letters: drawn.map((t) => t.toString()).join(" ") },
      });
      return isMultiplayer(s)
        ? announce(s, {
            key: "message.dumped",
            opts: { name: currentPlayer(s)?.name ?? "" },
          })
        : s;
    },
  });

  /** /peel: once the hand is empty and the grid is valid, draw a tile (or win if the bunch is empty) */
  const peel = commandRule("peel")({
    id: "peel",
    label: "rules.peel",
    handle: (s: State) => evaluateEvent(s, "validate"),
  });

  const peelDraw = submissionRule({
    id: "peelDraw",
    label: "rules.peelDraw",
    handle: (s: State) => {
      const b = getTileSet(s, bag.name);
      const h = getTileSet(s, hand);
      if (b == null || h == null) {
        return s;
      }
      const tilesUsed = `${getTileSet(s, grid)?.filledCount ?? 0}`;
      const time = formatDuration(now() - startTime);
      if (!isMultiplayer(s)) {
        if (b.filledCount === 0) {
          return addMessages(
            { ...s, over: true },
            { key: "message.bananas", opts: { time, tiles: tilesUsed } },
          );
        }
        const drawn = b.drawInto(h, 1);
        return addMessages(
          { ...s, score: s.score.addToBase(1) },
          {
            key: "message.peeled",
            opts: { letters: drawn.map((t) => t.toString()).join(" ") },
          },
        );
      }
      const name = currentPlayer(s)?.name ?? "";
      if (b.filledCount < hands.length) {
        return announce(
          { ...s, over: true },
          {
            key: "message.bananasWinner",
            opts: { name, time, tiles: tilesUsed },
          },
        );
      }
      // everyone draws a tile
      for (const { name: handName } of hands) {
        const each = getTileSet(s, handName);
        if (each) {
          b.drawInto(each, 1);
        }
      }
      return announce(addScore(s, 1), {
        key: "message.peeledAll",
        opts: { name, left: `${b.filledCount}` },
      });
    },
  });

  return {
    game: "bananagrams",
    tileSets: [...grids, ...hands, bag],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    players,
    turn: players ? 0 : undefined,
    simultaneous: players != null || undefined,
    rules: [
      // on enter: a word goes where it's put, or without a position wherever it fits, and
      // either way the grid must be left whole (which a /lift may have broken)
      placeWord(hand, grid, {
        candidateRules: [
          stagedConnected(grid),
          stagedWordsValid(grid),
          wholeGrid,
        ],
        centerFirstAt: center,
      }),
      gridIntact,

      // commands
      lift,
      dump,
      peel,
      shuffleTiles(hand),

      // on validate (triggered by peel)
      requireEmpty("hand", hand),
      wholeGrid,
      SUBMIT_IF_VALIDATED,

      // on submit
      peelDraw,
    ],
  };
}
