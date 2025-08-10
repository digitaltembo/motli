import { Dictionary, Score, State } from "../types";
import { realWord } from "../rules/validators/realWord";
import { Tile, TileSet } from "../TileSet";
import { addString } from "../rules/enter/addString";
import { LETTER_SCORE } from "../rules/submit/scores/letterScore";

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
  const tiles: Tile[] = Array.from({ length: d * d }).map(() => new Tile([]));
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
  const s = new TileSet(tiles);
  s.dimensions = [d];
  s.display = { style: "playArea" };
  return s;
}
export function scrabble(
  dictionary: Dictionary,
  tiles: TileSet,
  originalBoard?: boolean
): State {
  const playArea = octalSymmetry(originalBoard ? basicBoard : wwfBoard);
  playArea.display = { style: "playArea" };

  const board = tiles.selectRandom(7);
  board.dimensions = [7];
  board.display = { style: "board", score: true, boxed: true };

  const initialState: State = {
    tileSets: [board, playArea],
    dictionaries: [dictionary],
    lastModifiedTime: Date.now(),
    invalidities: [],
    score: new Score(),
    rules: [
      realWord(() => [playArea]),
      LETTER_SCORE,
      addString(
        "toPlayArea",
        () => playArea,
        () => board,
        {}
      ),
    ],
  };
  return initialState;
}
