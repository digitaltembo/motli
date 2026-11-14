import { Dictionary, Score, State } from "../types";
import { Tile, TileSet } from "../TileSet";
import { commandRule, submissionRule } from "../rules/events";
import { VALIDATE_ON_ENTER } from "../rules/enter/validateOnEnter";
import { SUBMIT_IF_VALIDATED } from "../rules/validators/submitIfValidated";
import { Notation, NOTATION_2D, placeWord } from "../rules/grid/placeWord";
import { stagedConnected, stagedWordsValid } from "../rules/grid/validators";
import { scoreStagedWords } from "../rules/grid/scoreStaged";
import { refillHand, takeFromHand } from "../rules/grid/handRules";
import { shuffleTiles } from "../rules/commands/shuffleTiles";
import {
  addMessages,
  addValidationErrors,
  getTileSet,
  TileSetIdentifier,
  getVar,
  setVar,
} from "../rules/utils";
import {
  addScore,
  advanceTurn,
  currentPlayers,
  finishGame,
  isMultiplayer,
  makePlayers,
  NEXT_TURN,
  perPlayerName,
} from "../rules/turns";

const basicBoard = [
  [4, 0, 0, 0, 1, 0, 0, 4],
  [0, 0, 2, 0, 0, 0, 3],
  [0, 1, 0, 0, 0, 3],
  [1, 0, 0, 0, 3],
  [0, 0, 0, 3],
  [0, 0, 2],
  [0, 1],
  [3],
];

const wwfBoard = [
  [0, 2, 0, 0, 4, 0, 0, 0],
  [0, 0, 3, 0, 0, 1, 0],
  [0, 0, 0, 1, 0, 0],
  [3, 0, 0, 0, 2],
  [0, 1, 0, 0],
  [0, 0, 2],
  [0, 0],
  [0],
];

function octalSymmetry(corner: number[][]) {
  const r = corner.length;
  const d = r * 2 - 1;
  const tiles: Tile[] = Array.from({ length: d * d }).map(() => Tile.empty());
  // map x <- [-R + 1, R - 1], y <- [-R + 1, R - 1] to index within 1d tiles array
  const index = (x: number, y: number) => {
    return x + r - 1 + (y + r - 1) * d;
  };
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < r; x++) {
      if (x <= r - y) {
        const value = corner[y][x];
        if (value > 0) {
          const reflectedCoords = [
            [x, y - r + 1],
            [r - y - 1, -x],
            [r - y - 1, x],
            [x, r - y - 1],
            [-x, r - y - 1],
            [y - r + 1, x],
            [y - r + 1, -x],
            [-x, y - r + 1],
          ] as const;
          for (const [i, j] of reflectedCoords) {
            tiles[index(i, j)].colors = [value];
          }
        }
      }
    }
  }
  const s = new TileSet("board", tiles);
  s.dimensions = [d];
  s.display = { style: "playArea", coordinates: true, title: "board" };
  return s;
}
/** Axis names for boards of more than 2 dimensions */
export const ND_AXES = "xyzwvutsrq";

/**
 * Notation for boards of any number of dimensions: 1-indexed coordinates of the first
 * cell, one per axis, followed by the axis the word runs along, e.g. "4,4,4x"
 */
export function ndNotation(dimensions: number): Notation {
  return {
    parse: (notation) => {
      const match = /^(\d+(?:,\d+)*)([a-z])$/.exec(notation);
      if (match == null) {
        return null;
      }
      const start = match[1].split(",").map((c) => parseInt(c, 10) - 1);
      const axis = ND_AXES.indexOf(match[2]);
      if (start.length !== dimensions || axis < 0 || axis >= dimensions) {
        return null;
      }
      return { start, axis };
    },
    format: ({ start, axis }) =>
      `${start.map((c) => c + 1).join(",")}${ND_AXES[axis]}`,
    axisName: (axis) => ND_AXES[axis],
  };
}

/**
 * A scrabble board of any number of dimensions and (odd) size. Premium squares extend the
 * standard layout: each coordinate is folded to its distance from the nearest edge and
 * scaled to the standard board's quadrant, and a cell gets the premium of the standard
 * board at its (smallest, largest) folded coordinates, provided every other coordinate
 * equals one of those two (so that the pattern stays symmetric along every axis)
 */
export function ndBoard(dimensions: number, size: number): TileSet {
  if (size < 3 || size % 2 === 0) {
    throw new Error("Board size must be odd and at least 3");
  }
  if (dimensions < 2 || dimensions > ND_AXES.length) {
    throw new Error(`Boards must have 2 to ${ND_AXES.length} dimensions`);
  }
  const cells = size ** dimensions;
  if (cells > 200_000) {
    throw new Error(`A ${size}^${dimensions} board is too big`);
  }
  const standard = octalSymmetry(basicBoard);
  const radius = (size - 1) / 2;
  const tiles = Array.from({ length: cells }).map((_, index) => {
    const folded: number[] = [];
    for (let axis = 0; axis < dimensions; axis++) {
      const c = Math.floor(index / size ** axis) % size;
      folded.push(Math.round((Math.min(c, size - 1 - c) * 7) / radius));
    }
    folded.sort((a, b) => a - b);
    const [lo, hi] = [folded[0], folded[folded.length - 1]];
    const tile = Tile.empty();
    if (folded.every((f) => f === lo || f === hi)) {
      const premium = standard.at(lo, hi)?.colors[0];
      if (premium) {
        tile.colors = [premium];
      }
    }
    return tile;
  });
  return new TileSet(
    "board",
    tiles,
    Array.from({ length: dimensions }).map(() => size),
    {
      style: "playArea",
      coordinates: true,
      crop: dimensions > 2,
      title: "board",
    },
  );
}

/** Size of a scrabble rack */
const RACK_SIZE = 7;

export type ScrabbleOpts = {
  /** Number of dimensions of the board (2 for regular scrabble) */
  dimensions: number;
  /** Width of the board along every axis; must be odd */
  size: number;
  /** Use the standard premium square layout rather than the alternate one */
  originalBoard: boolean;
  /**
   * Names of the players taking turns, or how many players there are;
   * fewer than 2 means a solo game
   */
  players: string[] | number;
};

/** Total score of the (non-empty) tiles in a tile set */
function tileValue(set?: TileSet) {
  return set?.tiles.reduce((acc, t) => acc + (t.empty ? 0 : t.score), 0) ?? 0;
}

/**
 * Scrabble: place words with "<word> [position]", e.g. "hello 8h" for across from
 * row 8 column h, or "hello h8" for down. Without a position, the word goes wherever it
 * validly can, or if there are several such places, they're offered as choices (best first).
 *
 * Solo, the game ends when the bag and rack are empty (or with /end, which subtracts the
 * value of the tiles left on the rack).
 *
 * With multiple players, players take turns, each with their own rack. A turn is a play,
 * a /swap, or a /pass. The game ends when a player uses their last tile with the bag empty
 * (everyone else loses the value of their rack, which goes to that player), when every
 * player has gone two turns in a row without scoring, or on /end
 */
export function scrabble(
  dictionary: Dictionary,
  tiles: TileSet,
  opts: Partial<ScrabbleOpts> | boolean = {},
): State {
  // previously the third argument was just `originalBoard`
  const {
    originalBoard = true,
    players: names = [],
    dimensions = 2,
    size = dimensions === 2 ? 15 : 7,
  } = typeof opts === "boolean" ? { originalBoard: opts } : opts;
  const players = makePlayers(names);

  const board =
    dimensions === 2 && size === 15
      ? octalSymmetry(originalBoard ? basicBoard : wwfBoard)
      : ndBoard(dimensions, size);
  const center = Math.floor(board.tiles.length / 2);
  const notation = dimensions === 2 ? NOTATION_2D : ndNotation(dimensions);

  const bag = tiles.clone();
  bag.name = "bag";
  bag.display = { style: "bag", countOnly: true, title: "bag" };

  const hands = (players ?? [undefined]).map((player, i) => {
    const hand = TileSet.empty(perPlayerName("hand", player && i), RACK_SIZE);
    hand.dimensions = [RACK_SIZE];
    hand.owner = player && i;
    hand.display = {
      style: "hand",
      score: true,
      boxed: true,
      title: player ? `${player.name}'s rack` : "rack",
      private: player != null,
    };
    bag.drawInto(hand, RACK_SIZE);
    return hand;
  });
  const hand = currentPlayers("hand");
  const scoring = { bingoSize: RACK_SIZE, bingoBonus: 50 };
  const placementRules = [
    stagedConnected(board.name, center),
    stagedWordsValid(board.name),
  ];

  // consecutive turns without scoring, to end multiplayer games where everyone is stuck
  const scorelessLimit = (players?.length ?? 0) * 2;
  const scorelessTurn = (s: State) => {
    const scoreless = getVar(s, "scoreless", 0) + 1;
    s = setVar(s, "scoreless", scoreless);
    if (players && scoreless >= scorelessLimit) {
      return finishGame(
        hands.reduce(
          (acc, h, i) => addScore(acc, -tileValue(getTileSet(acc, h.name)), i),
          addMessages(s, "message.allPassed"),
        ),
      );
    }
    return advanceTurn(s);
  };

  return {
    game: dimensions === 2 ? "scrabble" : "nd-scrabble",
    tileSets: [board, ...hands, bag],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    players,
    turn: players ? 0 : undefined,
    rules: [
      // on enter
      placeWord(hand, board.name, {
        candidateRules: placementRules,
        scoring,
        notation,
      }),
      VALIDATE_ON_ENTER,

      // on validate
      ...placementRules,
      SUBMIT_IF_VALIDATED,

      // on submit
      scoreStagedWords(board.name, scoring),
      submissionRule({
        id: "resetScoreless",
        label: "rules.resetScoreless",
        handle: (s: State) => setVar(s, "scoreless", 0),
      }),
      refillHand(hand, bag.name, RACK_SIZE),
      endWhenOut(hand, bag.name, hands),
      NEXT_TURN,

      // commands
      exchange(hand, bag.name, RACK_SIZE, scorelessTurn),
      commandRule("pass")({
        id: "pass",
        label: "rules.pass",
        handle: (s: State) =>
          isMultiplayer(s)
            ? scorelessTurn(s)
            : addValidationErrors(s, { label: "invalid.soloPass" }),
      }),
      shuffleTiles(hand),
      commandRule("end")({
        id: "endGame",
        label: "rules.endGame",
        // everyone loses the points left on their rack
        handle: (s: State) =>
          finishGame(
            hands.reduce(
              (acc, h, i) =>
                addScore(acc, -tileValue(getTileSet(acc, h.name)), i),
              s,
            ),
          ),
      }),
    ],
  };
}

/** /swap <letters>: return the letters to the bag and draw replacements (needs a full rack in the bag) */
function exchange(
  hand: TileSetIdentifier,
  bagName: string,
  minInBag: number,
  endTurn: (s: State) => State,
) {
  return commandRule("swap")({
    id: "exchange",
    label: "rules.exchange",
    handle: (s: State, ...args: string[]) => {
      const h = getTileSet(s, hand);
      const bag = getTileSet(s, bagName);
      const letters = args.join("").toLowerCase().split("");
      if (h == null || bag == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (letters.length === 0) {
        return addValidationErrors(s, { label: "invalid.swapFormat" });
      }
      if (bag.filledCount < minInBag) {
        return addValidationErrors(s, { label: "invalid.bagTooSmall" });
      }
      const returned: Tile[] = [];
      for (const letter of letters) {
        const tile = takeFromHand(s, hand, letter);
        if (tile == null) {
          return addValidationErrors(s, {
            label: { key: "invalid.notInHand", opts: { letter } },
          });
        }
        returned.push(tile);
      }
      // draw before returning so the same tiles can't be redrawn
      bag.drawInto(h, returned.length);
      returned.forEach((t) => bag.add(t));
      return endTurn(
        addMessages(s, {
          key: "message.swapped",
          opts: { count: `${returned.length}` },
        }),
      );
    },
  });
}

/**
 * Game ends once the current player's hand and the bag are both empty. Every other player
 * loses the value of their remaining tiles, and the player who went out gains it
 */
function endWhenOut(
  hand: TileSetIdentifier,
  bagName: string,
  hands: TileSet[],
) {
  return submissionRule({
    id: "endWhenOut",
    label: "rules.endWhenOut",
    handle: (s: State) => {
      const h = getTileSet(s, hand);
      const bag = getTileSet(s, bagName);
      if (h?.filledCount !== 0 || bag?.filledCount !== 0) {
        return s;
      }
      const out = s.turn ?? 0;
      let leftover = 0;
      hands.forEach((other, i) => {
        if (i !== out) {
          const value = tileValue(getTileSet(s, other.name));
          leftover += value;
          s = addScore(s, -value, i);
        }
      });
      return finishGame(isMultiplayer(s) ? addScore(s, leftover, out) : s);
    },
  });
}
