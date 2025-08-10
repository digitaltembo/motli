import { uuid } from "./uuid";

/** I dunno, prevent infinite loops or something */
const ITERATION_CAP = 100_000;

/** Options used for searching for a string in a tile set */
export type SearchOpts = {
  /** If set, will return as soon as a single match was found */
  selectFirst?: boolean;
  /** If set, will not allow tiles to be reused */
  requireUnique?: boolean;
  /** Limit the number of tiles that can be used to solve the problem */
  tileLimit?: number;
  /** Custom constraint around valid solutions, will be applied alongside requireUnique and tileLimit */
  customConstraint?: (tiles: Tile[]) => boolean;
};

/** Data format exported by running a tile analysis with the motli/go/corpus tool */
export type CorpusTileExport = Record<string, { count: number; score: number }>;

export type LetterOpts = {
  score?: number;
  colors?: number[];
  empty?: boolean;
};

export class Tile {
  id: string;
  /** should have at least one value, and linguistically probably most of the time it is a single letter */
  values: string[];
  score: number;
  colors: number[];
  empty: boolean;
  constructor(values: string[], opts?: LetterOpts) {
    this.id = uuid();
    this.values = values;
    this.score = opts?.score ?? 0;
    this.colors = opts?.colors ?? [];
    this.empty = opts?.empty ?? false;
  }
  static empty() {
    return new Tile([], { empty: true });
  }

  toString = () => this.values.join("/");
  clone = () => new Tile(this.values, { ...this });
}
type SetStyle = "bag" | "hand" | "playArea";
export type TileSetDisplay = {
  style?: SetStyle;
  score?: boolean;
  color?: boolean;
  boxed?: boolean;
  underline?: boolean;
};

/** Collection of tiles */
export class TileSet {
  /** Unique identifier of this static representation of a tileset */
  id: string;
  /** Identifier of this tileset that stays consistent across multiple tranforms */
  name: string;
  /** Array of tiles in this  */
  tiles: Tile[];
  display?: TileSetDisplay;
  /** Should probably figure out how this array translates to the actual dimensions */
  dimensions: number[];

  private solvedSearches: Record<string, Tile[][]> = {};

  constructor(
    name: string,
    tiles: Tile[] = [],
    dimensions: number[] = [],
    display: TileSetDisplay | undefined = undefined
  ) {
    this.name = name;
    this.id = uuid();
    this.tiles = tiles;
    this.dimensions = dimensions;
    this.display = display;
  }

  static empty(name: string, length: number) {
    return new TileSet(
      name,
      Array.from({ length }).map(() => Tile.empty())
    );
  }

  static fromCorpusTileSet(name: string, tiles: CorpusTileExport) {
    return new TileSet(
      name,
      Object.entries(tiles).flatMap(([letter, { count, score }]) =>
        Array.from({ length: count }).map(() => new Tile([letter], { score }))
      )
    );
  }

  get length() {
    return this.tiles.length;
  }
  add = (t: Tile, replaceEmpties?: boolean) => {
    if (replaceEmpties) {
      const idx = this.tiles.findIndex(({ values }) => values.length === 0);
      if (idx >= 0) {
        this.tiles[idx] = t;
        return t;
      }
    }
    this.tiles.push(t);
    return t;
  };

  /**
   * Puts a letter at the provided position
   * @param l the letter to add to the TileSet
   * @param position the location within the box to put the letter.
   * @returns the letter that previously was there
   */
  swapIn = (l: Tile, position: number): Tile => {
    const currentLetter = this.tiles[position];
    this.tiles[position] = l;
    return currentLetter;
  };

  /**
   * Swap tiles with the specied other tileset
   * @param toBox Destination tileset
   * @param fromLetterId letter id in this tileset to move to toBox
   * @param toLetterId letter id in toBox to move to this tileset
   */
  swapWith = (toBox: TileSet, fromLetterId: string, toLetterId: string) => {
    const fromLetterIdx = this.tiles.findIndex(({ id }) => id === fromLetterId);
    const toLetterIdx = toBox.tiles.findIndex(({ id }) => id === toLetterId);
    if (fromLetterIdx < 0 || toLetterIdx < 0) {
      throw new Error("Tile did not exist where expected");
    }
    this.swapIn(
      toBox.swapIn(this.tiles[fromLetterIdx], toLetterIdx),
      fromLetterIdx
    );
  };

  /**
   * Picks a letter out of the TileSet at random
   * @param replaceWith If provided, instead of simply removing the letter, it will be replaced with the passed in one
   * @returns the letter that was removed, or null if the TileSet is empty
   */
  popRandom = (replaceWith?: Tile): Tile | null => {
    if (this.tiles.length == 0) {
      return null;
    }
    const index = Math.floor(Math.random() * this.tiles.length);
    return this.popSpecific(this.tiles[index], replaceWith);
  };

  /**
   * Picks a letter at a specific index from the TileSet
   * @param letter The specific letter to be removed
   * @param replaceWith If provided, instead of simply removing the letter, it will be replaced with the passed in one
   * @returns the letter that was removed, or null if the specified letter isn't in the letter box
   */
  popIndex = (index: number, replaceWith?: Tile): Tile | null => {
    if (index < this.tiles.length) {
      this.popSpecific(this.tiles[index], replaceWith);
    }
    return null;
  };

  /**
   * Picks a specific letter from the TileSet
   * @param letter The specific letter to be removed
   * @param replaceWith If provided, instead of simply removing the letter, it will be replaced with the passed in one
   * @returns the letter that was removed, or null if the specified letter isn't in the letter box
   */
  popSpecific = ({ id }: Tile, replaceWith?: Tile): Tile | null => {
    const specific = this.tiles.find((l) => l.id === id);
    if (specific != null) {
      if (replaceWith) {
        this.tiles = this.tiles.map((l) => (l.id === id ? replaceWith : l));
      } else {
        this.tiles = this.tiles.filter((l) => l.id !== id);
      }
      return specific;
    }
    return null;
  };

  shuffle = () => {
    const newLetters: Tile[] = [];
    let nextLetter: true | Tile | null = true;
    while ((nextLetter = this.popRandom())) {
      newLetters.push(nextLetter);
    }
    this.tiles = newLetters;
  };

  clone = (): TileSet => new TileSet(this.name, [...this.tiles]);

  /** Creates a new TileSet of the same size as this one, filled with empty tiles */
  emptyClone = (): TileSet =>
    new TileSet(
      this.name,
      Array.from({ length: this.tiles.length }).map(() => Tile.empty())
    );

  /** Removes all tiles from this TileSet, adding them to the provided TileSet */
  emptyInto = (output: TileSet, onlyEmptySlots?: boolean) => {
    if (onlyEmptySlots) {
      /** TODO */
    }
    this.tiles.forEach((_, i) => output.add(this.swapIn(Tile.empty(), i)));
  };

  /** Hey does there need to be a canonical letter, instead of joining all letters */
  toString = (): string => {
    return this.tiles.map(({ values }) => values.join("/")).join(" ");
  };

  selectRandom = (name: string, size: number, replaceWith?: Tile): TileSet => {
    const newLetters: Tile[] = [];
    for (let i = 0; i < size; i++) {
      const nextLetter = this.popRandom(replaceWith?.clone());
      if (nextLetter !== null) {
        newLetters.push(nextLetter);
      } else {
        throw new Error("Could not create board");
      }
    }
    return new TileSet(name, newLetters);
  };

  search = (s: string, opts?: SearchOpts): Tile[][] => {
    const solutions: Record<string, Tile[][]> = { "": [] };

    let iterations = 0;
    const sectionsToSearch = [
      ...new Set([
        ...this.tiles.flatMap(({ values }) => values),
        ...Object.keys(this.solvedSearches),
      ]),
    ];

    const matchesConstraints = (solution: Tile[]): boolean => {
      if (opts?.tileLimit != null && solution.length > opts.tileLimit) {
        return true;
      }
      if (opts?.requireUnique) {
        const idSet = new Set<string>([]);
        for (const { id } of solution) {
          if (idSet.has(id)) {
            return false;
          }
          idSet.add(id);
        }
      }
      if (opts?.customConstraint?.(solution) === false) {
        return false;
      }
      return true;
    };

    while (Object.keys(solutions).length > 0) {
      if (s in this.solvedSearches) {
        return this.solvedSearches[s].filter(matchesConstraints);
      }
      if (s in solutions && opts?.selectFirst) {
        const potentialSolutions = solutions[s].filter(matchesConstraints);
        if (potentialSolutions.length > 0) {
          return potentialSolutions;
        }
      }
      iterations++;
      if (iterations > ITERATION_CAP) {
        // hopefully isn't necessary but like maybe we accidentally do some big searches
        throw new Error("Search failed, too involved");
      }
      // get the shortest prefix
      const [prefix, soFar] = Object.entries(solutions).reduce<
        [string, Tile[][]]
      >(
        (acc, [currentPrefix, currentSolutions]) =>
          currentPrefix.length < acc[0].length
            ? [currentPrefix, currentSolutions]
            : acc,
        [{ length: Number.POSITIVE_INFINITY } as string, []]
      );
      if (prefix) {
        this.solvedSearches[prefix] = soFar;
      }
      delete solutions[prefix];
      const suffix = s.substring(prefix.length);

      // add a solution to the next section on top of the solutions to the previous sections
      const addSolution = (section: string, sectionSolution: Tile[]) => {
        const newPrefix = prefix + section;
        const newSolutions =
          soFar.length === 0
            ? [sectionSolution]
            : soFar.map((singleSolution) => [
                ...singleSolution,
                ...sectionSolution,
              ]);

        if (newPrefix in solutions) {
          solutions[newPrefix].push(...newSolutions);
        } else {
          solutions[newPrefix] = newSolutions;
        }
      };

      for (const section of sectionsToSearch) {
        if (suffix.startsWith(section)) {
          const returnSolutions =
            opts?.selectFirst && section.length === suffix.length;
          if (section in this.solvedSearches) {
            for (const partialSolution of this.solvedSearches[section]) {
              if (returnSolutions) {
                const potentialSolution = [...soFar[0], ...partialSolution];
                if (matchesConstraints(potentialSolution)) {
                  return [potentialSolution];
                }
              }
              addSolution(section, partialSolution);
            }
          } else {
            for (const tile of this.tiles) {
              if (tile.values.includes(section)) {
                if (returnSolutions) {
                  return [[...soFar[0], tile]];
                }
                addSolution(section, [tile]);
              }
            }
          }
        }
      }
    }
    return this.solvedSearches[s]?.filter(matchesConstraints) ?? [];
  };
}
