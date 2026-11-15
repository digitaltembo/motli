import { enterRule } from "../events";
import { Tile, TileSet } from "../../TileSet";
import { Choice, Label, Rule, State } from "../../types";
import {
  addMessages,
  addValidationErrors,
  getTileSet,
  snapshot,
  stage,
  TileSetIdentifier,
} from "../utils";
import {
  cellsOf,
  coordsAt,
  formatPosition,
  fromNd,
  Line,
  LINES_2D,
  LineName,
  NdPosition,
  parsePosition,
  runsFormedBy,
  shape,
  spell,
  toNd,
} from "./coords";
import { scorePlacement, ScoreOpts } from "./scoreStaged";

/** How positions on a board are written by players */
export type Notation = {
  parse: (notation: string) => NdPosition | null;
  format: (position: NdPosition) => string;
  /** Human readable name of an axis, e.g. "across" */
  axisName: (axis: number) => string;
};

/** "8h" is row 8, column h, across; "h8" is the same cell, down */
export const NOTATION_2D: Notation = {
  parse: (notation) => {
    const p = parsePosition(notation);
    return p && toNd(p);
  },
  format: (position) => formatPosition(fromNd(position)),
  axisName: (axis) => (axis === 0 ? "across" : "down"),
};

/** Suffixes marking diagonal positions in 2d notation */
const DIAGONAL_MARK: Partial<Record<LineName, string>> = {
  "diagonal-down": "\\",
  "diagonal-up": "/",
};

/**
 * 2d notation for words running along the named lines (the position's axis numbers the
 * lines, in order): "8h" across from row 8 column h, "h8" down, and for diagonals, the
 * starting cell followed by "\\" (diagonally down to the right) or "/" (diagonally up to the right)
 */
export function notation2d(lines: LineName[]): Notation {
  const axisOf = (name: LineName) => lines.indexOf(name);
  return {
    parse: (notation) => {
      const mark = /^(\d+[a-z])([\\/])$/.exec(notation);
      if (mark) {
        const name = mark[2] === "/" ? "diagonal-up" : "diagonal-down";
        const p = parsePosition(mark[1]);
        const axis = axisOf(name);
        return p && axis >= 0 ? { start: [p.col, p.row], axis } : null;
      }
      const p = parsePosition(notation);
      const axis = p && axisOf(p.direction);
      return p && axis != null && axis >= 0
        ? { start: [p.col, p.row], axis }
        : null;
    },
    format: ({ start, axis }) => {
      const name = lines[axis] ?? "across";
      const mark = DIAGONAL_MARK[name];
      const [col, row] = start;
      return mark
        ? `${formatPosition({ row, col, direction: "across" })}${mark}`
        : formatPosition({ row, col, direction: name as "across" | "down" });
    },
    axisName: (axis) => (lines[axis] ?? "across").replace("-", " "),
  };
}

/** The lines named, as steps along each axis */
export function namedLines(lines: LineName[]): Line[] {
  return lines.map((name) => [...LINES_2D[name]]);
}

export type PlaceWordOpts = {
  /**
   * Validation rules deciding where a word may go when no position is given, run against
   * each candidate placement (e.g. connectivity and real words). Without any, every spot
   * the word physically fits is a candidate
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  candidateRules: Rule<any, string>[];
  /** Score candidates gridwords style, offering the best first */
  scoring: ScoreOpts;
  /**
   * When no position is given and the board is empty, place the word along the first
   * axis, centered on this index, instead of offering every possible spot
   */
  centerFirstAt: number;
  /** Most choices to offer at once */
  maxChoices: number;
  /** How positions are written; defaults to 2d notation */
  notation: Notation;
  /**
   * The lines words run along, which positions' axes number; the board's axes by default.
   * Should match the notation's
   */
  lines: Line[];
};

/**
 * Places the word on the board from the hand at the position, staging the placed tiles.
 * Letters already on the board must match; only empty cells take tiles from the hand
 */
function place(
  s: State,
  hand: TileSet,
  board: TileSet,
  word: string,
  position: NdPosition,
  notation: Notation,
  lines?: Line[],
): State {
  const cells = cellsOf(board, position, word.length, lines);
  if (cells == null) {
    return addValidationErrors(s, {
      label: "invalid.offBoard",
      invalidSectionIds: [board.id],
    });
  }
  const placed: number[] = [];
  for (let i = 0; i < word.length; i++) {
    const index = cells[i];
    const letter = word[i];
    const cell = board.tiles[index];
    if (!cell.empty) {
      if (!cell.values.includes(letter)) {
        return addValidationErrors(s, {
          label: {
            key: "invalid.conflictingTile",
            opts: {
              letter,
              existing: cell.toString(),
              position: notation.format({
                start: coordsAt(board, index),
                axis: 0,
              }),
            },
          },
          invalidSectionIds: [board.id],
        });
      }
      continue;
    }
    const handIndex = hand.tiles.findIndex(
      (t) => !t.empty && t.values.includes(letter),
    );
    if (handIndex < 0) {
      return addValidationErrors(s, {
        label: { key: "invalid.notInHand", opts: { letter } },
        invalidSectionIds: [hand.id],
      });
    }
    // copy rather than mutate the hand's tile, which may be shared with other states
    const tile = hand.swapIn(Tile.empty(), handIndex).clone();
    tile.colors = cell.colors;
    board.swapIn(tile, index);
    placed.push(index);
    s = {
      ...s,
      moves: [
        ...(s.moves ?? []),
        {
          action: "insert",
          tile,
          destination: { tileSetName: board.name, tile: cell, index },
        },
      ],
    };
  }
  if (placed.length === 0) {
    return addValidationErrors(s, { label: "invalid.noTilesPlaced" });
  }
  return stage(s, board.name, ...placed);
}

type Candidate = {
  position: NdPosition;
  words: string[];
  points?: number;
};

/** Cheap check of whether the word could possibly be placed in these cells, before trying it */
function couldPlace(
  board: TileSet,
  cells: number[],
  word: string,
  handLetters: Record<string, number>,
) {
  const needed: Record<string, number> = {};
  let placesAny = false;
  for (let i = 0; i < cells.length; i++) {
    const cell = board.tiles[cells[i]];
    if (cell.empty) {
      placesAny = true;
      needed[word[i]] = (needed[word[i]] ?? 0) + 1;
      if (needed[word[i]] > (handLetters[word[i]] ?? 0)) {
        return false;
      }
    } else if (!cell.values.includes(word[i])) {
      return false;
    }
  }
  return placesAny;
}

/** Every position where the word can be placed and passes the candidate rules */
function findCandidates(
  s: State,
  handId: TileSetIdentifier,
  boardId: TileSetIdentifier,
  word: string,
  opts: Partial<PlaceWordOpts>,
  notation: Notation,
): Candidate[] {
  const board = getTileSet(s, boardId);
  const hand = getTileSet(s, handId);
  if (board == null || hand == null) {
    return [];
  }
  const handLetters: Record<string, number> = {};
  for (const t of hand.tiles) {
    for (const v of t.empty ? [] : t.values) {
      handLetters[v] = (handLetters[v] ?? 0) + 1;
    }
  }
  const candidates: Candidate[] = [];
  const lineCount = opts.lines?.length ?? shape(board).length;
  for (let axis = 0; axis < lineCount; axis++) {
    for (let index = 0; index < board.tiles.length; index++) {
      const position = { start: coordsAt(board, index), axis };
      const cells = cellsOf(board, position, word.length, opts.lines);
      if (cells == null || !couldPlace(board, cells, word, handLetters)) {
        continue;
      }
      let trial = snapshot({ ...s, staged: {}, invalidities: [] });
      const trialHand = getTileSet(trial, handId);
      const trialBoard = getTileSet(trial, boardId);
      if (trialHand == null || trialBoard == null) {
        return [];
      }
      trial = place(
        trial,
        trialHand,
        trialBoard,
        word,
        position,
        notation,
        opts.lines,
      );
      for (const rule of opts.candidateRules ?? []) {
        if (trial.invalidities.length > 0) {
          break;
        }
        trial = rule.handle("validate", trial);
      }
      if (trial.invalidities.length > 0) {
        continue;
      }
      const placed = trial.staged?.[trialBoard.name] ?? [];
      candidates.push({
        position,
        ...(opts.scoring
          ? scorePlacement(trialBoard, placed, opts.scoring)
          : {
              words: runsFormedBy(trialBoard, placed, opts.lines).map((r) =>
                spell(trialBoard, r),
              ),
            }),
      });
    }
  }
  if (opts.scoring) {
    candidates.sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  }
  return candidates;
}

function choiceLabel(word: string, c: Candidate, notation: Notation): Label {
  return {
    key: c.points != null ? "choice.placementScored" : "choice.placement",
    opts: {
      position: notation.format(c.position),
      direction: notation.axisName(c.position.axis),
      words: c.words.join(", ") || word,
      points: `${c.points ?? ""}`,
    },
  };
}

/**
 * Enter rule for placing a word onto a board from a hand: "<word> [position]". In the
 * default 2d notation, e.g. "hello 8h" (across from row 8 column h) or "hello h8" (down).
 *
 * The full word should be spelled out, including letters already on the board, which
 * must match. Only empty cells take tiles from the hand. A placed tile takes on the colors
 * of the cell it is placed on (so board premiums remain visible). The indices of placed
 * tiles are staged on the board for later validation/scoring rules.
 *
 * Without a position, the word is played at the only valid spot if there is just one,
 * and otherwise the valid spots are offered as choices
 */
export function placeWord(
  handId: TileSetIdentifier,
  boardId: TileSetIdentifier,
  opts: Partial<PlaceWordOpts> = {},
): Rule<"enter", "placeWord"> {
  const maxChoices = opts.maxChoices ?? 9;
  const notation = opts.notation ?? NOTATION_2D;
  return enterRule({
    id: "placeWord",
    label: "rules.placeWord",
    handle: (s: State, rawWord?: string, rawPosition?: string) => {
      const hand = getTileSet(s, handId);
      const board = getTileSet(s, boardId);
      if (hand == null || board == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      const word = rawWord?.toLowerCase() ?? "";
      if (!/^[a-z]+$/.test(word)) {
        return addValidationErrors(s, { label: "invalid.placementFormat" });
      }

      if (rawPosition) {
        const position = notation.parse(rawPosition.toLowerCase());
        if (position == null) {
          return addValidationErrors(s, { label: "invalid.placementFormat" });
        }
        return place(s, hand, board, word, position, notation, opts.lines);
      }

      if (opts.centerFirstAt != null && board.filledCount === 0) {
        const start = coordsAt(board, opts.centerFirstAt);
        start[0] = Math.max(0, start[0] - Math.floor((word.length - 1) / 2));
        return place(
          s,
          hand,
          board,
          word,
          { start, axis: 0 },
          notation,
          opts.lines,
        );
      }

      const candidates = findCandidates(
        s,
        handId,
        boardId,
        word,
        opts,
        notation,
      );
      if (candidates.length === 0) {
        return addValidationErrors(s, {
          label: { key: "invalid.noValidPlacement", opts: { word } },
        });
      }
      if (candidates.length === 1) {
        const [only] = candidates;
        return addMessages(
          place(s, hand, board, word, only.position, notation, opts.lines),
          {
            key: "message.placedAt",
            opts: { word, position: notation.format(only.position) },
          },
        );
      }
      const choices: Choice[] = candidates.slice(0, maxChoices).map((c) => ({
        label: choiceLabel(word, c, notation),
        input: `${word} ${notation.format(c.position)}`,
      }));
      return addMessages(
        { ...s, choices },
        {
          key:
            candidates.length > maxChoices
              ? "message.choosePlacementMore"
              : "message.choosePlacement",
          opts: {
            word,
            count: `${candidates.length}`,
            shown: `${choices.length}`,
          },
        },
      );
    },
  });
}
