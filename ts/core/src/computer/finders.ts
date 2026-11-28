/**
 * Searches for plays, one for each way a play can be made. Each finds plausible plays
 * quickly, leaving the game's rules to decide which are allowed (see computer.ts)
 */
import { Tile, TILE_COLOR, TileSet } from "../TileSet";
import { State } from "../types";
import { getTileSet, TileSetIdentifier } from "../rules/utils";
import {
  axisLines,
  coordsAt,
  formatPosition,
  indexAt,
  Line,
  neighbors,
  neighbors8,
  offset,
  shape,
} from "../rules/grid/coords";
import type { Notation } from "../rules/grid/placeWord";
import { scorePlacement, ScoreOpts } from "../rules/grid/scoreStaged";
import { evaluateGuess, markCounts } from "../games/components/guess";
import { Candidate } from "./computer";
import { countLetters, Letters, Lexicon, Node, wordsFrom } from "./lexicon";

/** Candidates, longest word first, for finders that can't tell how much a word scores */
function longestFirst(words: Iterable<string>, input = (w: string) => w) {
  return [...new Set(words)]
    .sort((a, b) => b.length - a.length)
    .map((w): Candidate => ({ input: input(w) }));
}

// ---------------------------------------------------------------- placing on a board

export type PlacementOpts = {
  hand: TileSetIdentifier;
  board: TileSetIdentifier;
  /** The lines words run along; the board's axes by default */
  lines?: Line[];
  notation: Notation;
  /** The cell the first word must cover; the middle of the board by default */
  start?: number;
  /** How placements score, for boards that score them */
  scoring?: ScoreOpts;
  /**
   * Most empty cells a word can run through before it reaches the tiles already played,
   * which keeps searches with big hands quick
   */
  maxLead: number;
  /** Stop after looking at this many letters, so huge searches stay quick */
  budget: number;
};

/** A word that can be placed on a board */
export type Placement = {
  word: string;
  /** The cells the hand's tiles go in */
  placed: number[];
  /** What to type to place it */
  input: string;
  /** What it scores, for boards that score placements */
  points?: number;
};

/**
 * Every word that can be placed on the board from the hand, crossing or touching the tiles
 * already on it (or covering the start cell, on an empty board), where every word the
 * placement forms is a real word. The usual gridwords search: along each line, from each
 * cell a word can start at, follow the trie through the board's letters and the hand's,
 * only placing letters that make real words across the line
 */
export function placements(
  s: State,
  opts: Partial<PlacementOpts> & Pick<PlacementOpts, "notation">,
): Placement[] {
  const board = getTileSet(s, opts.board ?? "board");
  const hand = getTileSet(s, opts.hand ?? "hand");
  if (board == null || hand == null) {
    return [];
  }
  const lexicon = Lexicon.of(s);
  const lines = opts.lines ?? axisLines(shape(board).length);
  const size = board.tiles.length;
  const filled = (i: number) => !board.tiles[i].empty;
  const letterAt = (i: number) => board.tiles[i].values[0] ?? "";

  const counts = countLetters(hand.tiles);
  const scores = new Map<string, number>();
  for (const t of hand.tiles) {
    if (!t.empty && t.values[0] && !scores.has(t.values[0])) {
      scores.set(t.values[0], t.score);
    }
  }
  let inHand = [...counts.values()].reduce((a, b) => a + b, 0);
  if (inHand === 0) {
    return [];
  }

  // the cell after (and before) each cell along each line, or -1 off the board
  const next = lines.map((line) =>
    Int32Array.from({ length: size }, (_, i) => offset(board, i, line, 1)),
  );
  const prev = lines.map((line) =>
    Int32Array.from({ length: size }, (_, i) => offset(board, i, line, -1)),
  );

  // plays must touch the tiles already played, or cover the start
  const anchors = new Set<number>();
  if (board.filledCount === 0) {
    anchors.add(opts.start ?? middleOf(board));
  } else {
    for (let i = 0; i < size; i++) {
      if (!filled(i) && neighbors(board, i, lines).some(filled)) {
        anchors.add(i);
      }
    }
  }

  // which letters can go in an empty cell, by the words they'd make along the other lines
  // (null: any, since there are no tiles next to it along them)
  const crossCache = new Map<number, Set<string> | null>();
  const crossAllowed = (cell: number, along: number): Set<string> | null => {
    const key = cell * lines.length + along;
    if (crossCache.has(key)) {
      return crossCache.get(key)!;
    }
    let allowed: Set<string> | null = null;
    lines.forEach((_, l) => {
      if (l === along) {
        return;
      }
      let before = "";
      for (let i = prev[l][cell]; i >= 0 && filled(i); i = prev[l][i]) {
        before = letterAt(i) + before;
      }
      let after = "";
      for (let i = next[l][cell]; i >= 0 && filled(i); i = next[l][i]) {
        after += letterAt(i);
      }
      if (!before && !after) {
        return;
      }
      const ok = new Set<string>();
      const node = lexicon.walk(lexicon.root, before);
      for (const letter of counts.keys()) {
        if (lexicon.isWord(lexicon.walk(lexicon.walk(node, letter), after))) {
          ok.add(letter);
        }
      }
      allowed = allowed
        ? new Set([...(allowed as Set<string>)].filter((x) => ok.has(x)))
        : ok;
    });
    crossCache.set(key, allowed);
    return allowed;
  };

  const maxLead = Math.min(inHand, opts.maxLead ?? 8);
  let budget = opts.budget ?? 400_000;
  const found: Placement[] = [];
  const scratch = new TileSet(board.name, [...board.tiles], board.dimensions);

  const record = (
    start: number,
    axis: number,
    word: string,
    placed: number[],
  ) => {
    const input = `${word} ${opts.notation.format({ start: coordsAt(board, start), axis })}`;
    if (!opts.scoring) {
      found.push({ word, placed: [...placed], input });
      return;
    }
    // score it by placing it on a copy of the board for a moment
    for (let n = 0, w = 0; n < placed.length; w++) {
      const cell = cellAlong(start, axis, w);
      if (cell === placed[n]) {
        const letter = word[w];
        scratch.tiles[cell] = new Tile([letter], {
          score: scores.get(letter) ?? 0,
          colors: board.tiles[cell].colors,
        });
        n++;
      }
    }
    const { points } = scorePlacement(scratch, placed, opts.scoring);
    for (const cell of placed) {
      scratch.tiles[cell] = board.tiles[cell];
    }
    found.push({ word, placed: [...placed], input, points });
  };
  const cellAlong = (start: number, axis: number, n: number) => {
    let cell = start;
    for (let i = 0; i < n; i++) {
      cell = next[axis][cell];
    }
    return cell;
  };

  for (let axis = 0; axis < lines.length; axis++) {
    const placed: number[] = [];
    const visit = (
      start: number,
      cell: number,
      node: Node,
      word: string,
      connected: boolean,
    ) => {
      if (--budget < 0) {
        return;
      }
      const go = (n: Node, w: string, c: boolean) => {
        const after = next[axis][cell];
        if (
          w.length > 1 &&
          placed.length > 0 &&
          c &&
          lexicon.isWord(n) &&
          (after < 0 || !filled(after))
        ) {
          record(start, axis, w, placed);
        }
        if (after >= 0 && (filled(after) || inHand > 0)) {
          visit(start, after, n, w, c);
        }
      };
      if (filled(cell)) {
        const n = lexicon.walk(node, letterAt(cell));
        if (n >= 0) {
          go(n, word + letterAt(cell), true);
        }
        return;
      }
      const allowed = crossAllowed(cell, axis);
      const anchor = anchors.has(cell);
      for (const [letter, count] of counts) {
        if (count <= 0 || (allowed && !allowed.has(letter))) {
          continue;
        }
        const n = lexicon.walk(node, letter);
        if (n < 0) {
          continue;
        }
        counts.set(letter, count - 1);
        inHand--;
        placed.push(cell);
        go(n, word + letter, connected || anchor);
        placed.pop();
        inHand++;
        counts.set(letter, count);
      }
    };
    for (let start = 0; start < size; start++) {
      // words can't start right after a tile
      const before = prev[axis][start];
      if (before >= 0 && filled(before)) {
        continue;
      }
      // nor too far ahead of the tiles they reach
      let lead = 0;
      let cell = start;
      while (
        cell >= 0 &&
        !anchors.has(cell) &&
        !filled(cell) &&
        lead <= maxLead
      ) {
        lead++;
        cell = next[axis][cell];
      }
      if (cell < 0 || lead >= maxLead + (filled(cell) ? 1 : 0)) {
        continue;
      }
      visit(start, start, lexicon.root, "", false);
    }
  }
  return found;
}

/** The cell in the middle of the board */
function middleOf(board: TileSet) {
  return indexAt(
    board,
    shape(board).map((n) => Math.floor(n / 2)),
  );
}

// ---------------------------------------------------------------- tracing through a grid

/** Every word that can be traced through adjacent tiles of the grid */
export function tracedWords(
  s: State,
  grid: TileSetIdentifier,
  opts: { diagonals: boolean; reuse: boolean; minLength?: number },
): Candidate[] {
  const board = getTileSet(s, grid);
  if (board == null) {
    return [];
  }
  const lexicon = Lexicon.of(s);
  const minLength = opts.minLength ?? 2;
  const adjacent = board.tiles.map((_, i) =>
    opts.diagonals ? neighbors8(board, i) : neighbors(board, i),
  );
  const words = new Set<string>();
  const onPath = new Uint8Array(board.tiles.length);
  let budget = 500_000;
  const visit = (i: number, node: Node, word: string) => {
    const tile = board.tiles[i];
    if (tile.empty || --budget < 0) {
      return;
    }
    for (const value of tile.values) {
      const n = lexicon.walk(node, value);
      if (!value || n < 0) {
        continue;
      }
      const w = word + value;
      if (w.length >= minLength && lexicon.isWord(n)) {
        words.add(w);
      }
      onPath[i]++;
      for (const j of adjacent[i]) {
        if (opts.reuse || onPath[j] === 0) {
          visit(j, n, w);
        }
      }
      onPath[i]--;
    }
  };
  board.tiles.forEach((_, i) => visit(i, lexicon.root, ""));
  return longestFirst(words);
}

// ---------------------------------------------------------------- spelling from letters

/** Every word that can be spelled with the tiles */
export function spelledWords(
  s: State,
  from: TileSetIdentifier,
  opts: { reuse: boolean; minLength?: number },
): Candidate[] {
  const source = getTileSet(s, from);
  if (source == null) {
    return [];
  }
  const found = wordsFrom(Lexicon.of(s), countLetters(source.tiles), {
    reuse: opts.reuse,
    minLength: opts.minLength ?? 2,
  });
  return longestFirst(
    (function* () {
      for (const { word } of found) {
        yield word;
      }
    })(),
  );
}

// ---------------------------------------------------------------- anagrams

/**
 * Words to claim from the pool, or to grow from words already claimed (by rearranging them
 * with at least one pool tile), valued by how many tiles they win the player, plus how many
 * they take from someone else
 */
export function anagramPlays(
  s: State,
  pool: TileSetIdentifier,
  words: TileSet[],
  me: number | undefined,
  minLength = 2,
): Candidate[] {
  const p = getTileSet(s, pool);
  if (p == null) {
    return [];
  }
  const lexicon = Lexicon.of(s);
  const poolLetters = countLetters(p.tiles);
  const found: Candidate[] = [];
  for (const { word } of wordsFrom(lexicon, poolLetters, {
    minLength,
    budget: 200_000,
  })) {
    found.push({ input: word, value: word.length });
  }
  for (const set of words) {
    const old = set.word();
    const base = countLetters(set.tiles);
    const both: Letters = new Map(poolLetters);
    for (const [letter, n] of base) {
      both.set(letter, (both.get(letter) ?? 0) + n);
    }
    const theirs = set.owner !== me;
    for (const { word, used } of wordsFrom(lexicon, both, {
      minLength: Math.max(minLength, old.length + 1),
      budget: 200_000,
    })) {
      if (word.includes(old) || !usesAll(used, base)) {
        continue;
      }
      found.push({
        input: `${word} ${old}`,
        value: theirs ? word.length + old.length : word.length - old.length,
      });
    }
  }
  return found;
}

function usesAll(used: string[], base: Letters) {
  const counts = countLetters(used.map((v) => ({ empty: false, values: [v] })));
  return [...base].every(([letter, n]) => (counts.get(letter) ?? 0) >= n);
}

// ---------------------------------------------------------------- guessing a secret word

const wordsByLength = new WeakMap<Lexicon, Map<number, string[]>>();

/** Every word of the lexicon with the given number of letters */
function wordsOfLength(lexicon: Lexicon, length: number): string[] {
  let byLength = wordsByLength.get(lexicon);
  if (byLength == null) {
    byLength = new Map();
    wordsByLength.set(lexicon, byLength);
  }
  let words = byLength.get(length);
  if (words == null) {
    words = [];
    const visit = (node: Node, word: string) => {
      if (word.length === length) {
        if (lexicon.isWord(node)) {
          words!.push(word);
        }
        return;
      }
      for (const [letter, child] of lexicon.children(node)) {
        visit(child, word + letter);
      }
    };
    visit(lexicon.root, "");
    byLength.set(length, words);
  }
  return words;
}

/**
 * A board of wordguess guesses, and the set beside it marking only how many letters of
 * each are right, if its letters aren't marked themselves
 */
export type GuessBoard = { board: TileSetIdentifier; marks?: TileSetIdentifier };

/** The rows guessed on a board, with their marks, and the words its secret could still be */
function guessState(s: State, { board, marks }: GuessBoard, length: number) {
  const b = getTileSet(s, board);
  if (b == null) {
    return undefined;
  }
  const counted = marks != null ? getTileSet(s, marks) : undefined;
  // how a guess would be marked, were the secret word `answer`
  const markOf = counted
    ? (guess: string, answer: string) =>
        markCounts(evaluateGuess(guess, answer))
    : evaluateGuess;
  const rows = Math.floor(b.tiles.length / length);
  const marked: { word: string; colors: number[] }[] = [];
  for (let row = 0; row < rows; row++) {
    const tiles = b.tiles.slice(row * length, (row + 1) * length);
    if (tiles.some((t) => t.empty)) {
      break;
    }
    marked.push({
      word: tiles.map((t) => t.values[0]).join(""),
      colors: counted
        ? counted.tiles
            .slice(row * length, (row + 1) * length)
            .map((t) => t.colors[0] ?? 0)
        : tiles.map((t) => t.colors[0] ?? TILE_COLOR.absent),
    });
  }
  const guessed = new Set(marked.map((m) => m.word));
  const all = wordsOfLength(Lexicon.of(s), length).filter(
    (w) => !guessed.has(w),
  );
  const possible = all.filter((w) =>
    marked.every((m) =>
      markOf(m.word, w).every((c, i) => c === m.colors[i]),
    ),
  );
  return { rows, marked, all, possible, markOf };
}

/**
 * Guesses of the secret word, best first, given the marks on the guesses so far. With
 * several words it could still be, the best guesses split them into the most groups by how
 * they'd be marked (so the next marks tell the most), whether or not they could be the
 * word themselves. Those are looked for among the guesses with the letters most common in
 * the words it could still be
 */
export function guesses(
  s: State,
  board: TileSetIdentifier | GuessBoard,
  length: number,
) {
  const known = guessState(
    s,
    typeof board === "object" && "board" in board ? board : { board },
    length,
  );
  if (known == null) {
    return [];
  }
  const { rows, marked, all, possible, markOf } = known;
  // how many of the possible words have each letter, and each letter in each place
  const anywhere = new Map<string, number>();
  const at = Array.from({ length }, () => new Map<string, number>());
  for (const w of possible) {
    for (const letter of new Set(w)) {
      anywhere.set(letter, (anywhere.get(letter) ?? 0) + 1);
    }
    [...w].forEach((letter, i) =>
      at[i].set(letter, (at[i].get(letter) ?? 0) + 1),
    );
  }
  const common = (w: string) =>
    [...new Set(w)].reduce((acc, l) => acc + (anywhere.get(l) ?? 0), 0) +
    [...w].reduce((acc, l, i) => acc + (at[i].get(l) ?? 0), 0) / 2;
  const best = (words: string[], n: number) =>
    words
      .map((w) => ({ w, v: common(w) }))
      .sort((a, b) => b.v - a.v)
      .slice(0, n)
      .map(({ w }) => w);
  // with only a guess or two left (or a couple of words), guess one it could be
  if (possible.length <= 2 || rows - marked.length <= 1) {
    return best(possible, 50).map(
      (w, i): Candidate => ({ input: w, value: -i }),
    );
  }
  const step = Math.max(1, Math.floor(possible.length / 400));
  const sample = possible.filter((_, i) => i % step === 0);
  const isPossible = new Set(possible);
  return [...new Set([...best(all, 150), ...best(possible, 30)])]
    .map((w): Candidate => {
      const groups = new Set(sample.map((a) => markOf(w, a).join()));
      return { input: w, value: groups.size + (isPossible.has(w) ? 0.5 : 0) };
    })
    .sort((a, b) => b.value! - a.value!);
}

/**
 * Guesses when there are several secret words, each on its own board: a word that's all
 * one board's could still be, if there's one, or else the best guesses for the board
 * with the fewest words left
 */
export function guessesAcross(
  s: State,
  boards: GuessBoard[],
  length: number,
) {
  if (boards.length <= 1) {
    return boards.length ? guesses(s, boards[0], length) : [];
  }
  const left = boards.map((board) => ({
    board,
    possible: guessState(s, board, length)?.possible ?? [],
  }));
  const known = left.filter((l) => l.possible.length === 1);
  if (known.length > 0) {
    return known.map(
      (l, i): Candidate => ({ input: l.possible[0], value: -i }),
    );
  }
  const fewest = left
    .filter((l) => l.possible.length > 0)
    .reduce((a, b) => (b.possible.length < a.possible.length ? b : a), left[0]);
  return guesses(s, fewest.board, length);
}

// ---------------------------------------------------------------- word searches

/** The listed words, found in a grid along any straight line, as their first and last cells */
export function hiddenWordMarks(s: State, gridName: string, listName: string) {
  const grid = getTileSet(s, gridName);
  const list = getTileSet(s, listName);
  if (grid == null || list == null) {
    return [];
  }
  const found: Candidate[] = [];
  const directions = [-1, 0, 1].flatMap((dr) =>
    [-1, 0, 1].map((dc) => [dr, dc] as const),
  );
  const at = (row: number, col: number) => grid.at(row, col)?.values[0];
  for (const { values, colors } of list.tiles) {
    const word = values[0];
    if (!word || colors.length > 0) {
      continue;
    }
    search: for (let row = 0; row < grid.height; row++) {
      for (let col = 0; col < grid.width; col++) {
        for (const [dr, dc] of directions) {
          if (
            (dr || dc) &&
            [...word].every((l, i) => at(row + dr * i, col + dc * i) === l)
          ) {
            const end = word.length - 1;
            const cell = (r: number, c: number) =>
              formatPosition({ row: r, col: c, direction: "across" });
            found.push({
              input: `${cell(row, col)} ${cell(row + dr * end, col + dc * end)}`,
            });
            break search;
          }
        }
      }
    }
  }
  return found;
}
