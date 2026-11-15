import { validationRule } from "../events";
import { Rule, State } from "../../types";
import { addValidationErrors, getTileSet, TileSetIdentifier } from "../utils";
import {
  allRuns,
  isConnected,
  Line,
  neighbors,
  runsFormedBy,
  spell,
} from "./coords";

function containsWord(s: State, word: string) {
  return s.dictionaries.some((d) => d.contains(word));
}

/**
 * Every word formed by the tiles staged on the board this command must be a real word,
 * and at least one word must have been formed
 */
export function stagedWordsValid(
  boardId: TileSetIdentifier,
  /** The lines words run along; the board's axes by default */
  lines?: Line[],
): Rule<"validate", "stagedWordsValid"> {
  return validationRule({
    id: "stagedWordsValid",
    label: "rules.stagedWordsValid",
    handle: (s: State) => {
      const board = getTileSet(s, boardId);
      if (board == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      const runs = runsFormedBy(board, s.staged?.[board.name] ?? [], lines);
      if (runs.length === 0) {
        return addValidationErrors(s, { label: "invalid.noWordFormed" });
      }
      const invalid = runs
        .map((run) => spell(board, run))
        .filter((w) => !containsWord(s, w));
      if (invalid.length > 0) {
        return addValidationErrors(s, {
          label: {
            key: "invalid.notWords",
            opts: { words: invalid.join(", ") },
          },
          invalidSectionIds: [board.id],
        });
      }
      return s;
    },
  });
}

/**
 * Tiles staged this command must connect to tiles already on the board. If the board was
 * otherwise empty, they must instead cover the start index (when one is provided)
 */
export function stagedConnected(
  boardId: TileSetIdentifier,
  startIndex?: number,
  /** The lines along which tiles touch; the board's axes by default */
  lines?: Line[],
): Rule<"validate", "stagedConnected"> {
  return validationRule({
    id: "stagedConnected",
    label: "rules.stagedConnected",
    handle: (s: State) => {
      const board = getTileSet(s, boardId);
      if (board == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      const staged = new Set(s.staged?.[board.name] ?? []);
      const firstPlay = board.tiles.every((t, i) => t.empty || staged.has(i));
      if (firstPlay) {
        if (startIndex != null && !staged.has(startIndex)) {
          return addValidationErrors(s, {
            label: "invalid.mustCoverStart",
            invalidSectionIds: [board.id],
          });
        }
        return s;
      }
      const touches = [...staged].some((i) =>
        neighbors(board, i, lines).some(
          (n) => !staged.has(n) && !board.tiles[n].empty,
        ),
      );
      if (!touches) {
        return addValidationErrors(s, {
          label: "invalid.notConnected",
          invalidSectionIds: [board.id],
        });
      }
      return s;
    },
  });
}

/**
 * Every run of 2+ tiles across the entire board must be a real word,
 * and all tiles on the board must be connected
 */
export function wholeGridValid(
  boardId: TileSetIdentifier,
  /** The lines words run along; the board's axes by default */
  lines?: Line[],
): Rule<"validate", "wholeGridValid"> {
  return validationRule({
    id: "wholeGridValid",
    label: "rules.wholeGridValid",
    handle: (s: State) => {
      const board = getTileSet(s, boardId);
      if (board == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (board.filledCount === 0) {
        return addValidationErrors(s, { label: "invalid.noWordFormed" });
      }
      if (!isConnected(board, lines)) {
        return addValidationErrors(s, {
          label: "invalid.gridNotConnected",
          invalidSectionIds: [board.id],
        });
      }
      const invalid = allRuns(board, lines)
        .map((run) => spell(board, run))
        .filter((w) => !containsWord(s, w));
      if (invalid.length > 0) {
        return addValidationErrors(s, {
          label: {
            key: "invalid.notWords",
            opts: { words: invalid.join(", ") },
          },
          invalidSectionIds: [board.id],
        });
      }
      return s;
    },
  });
}

/** The tile set must have no tiles left in it */
export function requireEmpty<Id extends string>(
  id: Id,
  tileSetId: TileSetIdentifier,
): Rule<"validate", `requireEmpty.${Id}`> {
  return validationRule({
    id: `requireEmpty.${id}`,
    label: "rules.requireEmpty",
    handle: (s: State) => {
      const set = getTileSet(s, tileSetId);
      if (set == null) {
        return addValidationErrors(s, { label: "invalid.invalidTileSet" });
      }
      if (set.filledCount > 0) {
        return addValidationErrors(s, {
          label: {
            key: "invalid.tilesRemaining",
            opts: { count: `${set.filledCount}` },
          },
          invalidSectionIds: [set.id],
        });
      }
      return s;
    },
  });
}
