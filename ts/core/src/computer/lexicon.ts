import { Dictionary, State } from "../types";

const A = 97;
/** A node of the trie, by index; -1 for none */
export type Node = number;
const NONE = -1;

/**
 * The words of a dictionary as a trie, for searching for words letter by letter (e.g. along
 * a board, or through a grid). Kept compact, since dictionaries can have hundreds of
 * thousands of words: each node stores its letter, its first child and its next sibling.
 * Only words of the letters a to z are kept
 */
export class Lexicon {
  readonly root: Node = 0;
  private letters = new Uint8Array(1024);
  private firstChild = new Int32Array(1024).fill(NONE);
  private nextSibling = new Int32Array(1024).fill(NONE);
  private terminal = new Uint8Array(1024);
  private size = 1;

  constructor(words: Iterable<string>) {
    for (const word of words) {
      if (/^[a-z]+$/.test(word)) {
        this.insert(word);
      }
    }
  }

  /** The words of the dictionaries the state checks words against */
  static of(s: State): Lexicon {
    return lexiconOf(s.dictionaries);
  }

  /** The child of the node for the letter (a single character), or -1 */
  child(node: Node, letter: string): Node {
    const code = letter.charCodeAt(0) - A;
    for (let c = this.firstChild[node]; c !== NONE; c = this.nextSibling[c]) {
      if (this.letters[c] === code) {
        return c;
      }
    }
    return NONE;
  }

  /** The node reached by following the string from the node, or -1 */
  walk(node: Node, s: string): Node {
    for (let i = 0; i < s.length && node !== NONE; i++) {
      node = this.child(node, s[i]);
    }
    return node;
  }

  /** Whether the path to the node spells a word */
  isWord(node: Node) {
    return node !== NONE && this.terminal[node] === 1;
  }

  contains(word: string) {
    return this.isWord(this.walk(this.root, word));
  }

  /** The node's children, with their letters */
  *children(node: Node): Iterable<[letter: string, child: Node]> {
    for (let c = this.firstChild[node]; c !== NONE; c = this.nextSibling[c]) {
      yield [String.fromCharCode(this.letters[c] + A), c];
    }
  }

  private insert(word: string) {
    let node = this.root;
    for (const letter of word) {
      let next = this.child(node, letter);
      if (next === NONE) {
        next = this.add(letter.charCodeAt(0) - A);
        this.nextSibling[next] = this.firstChild[node];
        this.firstChild[node] = next;
      }
      node = next;
    }
    this.terminal[node] = 1;
  }

  private add(code: number): Node {
    if (this.size === this.letters.length) {
      const grow = <T extends Uint8Array | Int32Array>(a: T, fill: number) => {
        const bigger = new (a.constructor as new (n: number) => T)(
          a.length * 2,
        );
        bigger.fill(fill);
        bigger.set(a);
        return bigger;
      };
      this.letters = grow(this.letters, 0);
      this.firstChild = grow(this.firstChild, NONE);
      this.nextSibling = grow(this.nextSibling, NONE);
      this.terminal = grow(this.terminal, 0);
    }
    this.letters[this.size] = code;
    return this.size++;
  }
}

const cache = new WeakMap<object, Lexicon>();

/** The trie of the dictionaries' words, built once for each */
export function lexiconOf(dictionaries: Dictionary[]): Lexicon {
  // states keep their dictionaries' array as they change, so either identifies them
  const key = dictionaries.length === 1 ? dictionaries[0] : dictionaries;
  let lexicon = cache.get(key);
  if (lexicon == null) {
    lexicon = new Lexicon(
      (function* () {
        for (const d of dictionaries) {
          for (const { word } of d.allWords()) {
            yield word;
          }
        }
      })(),
    );
    cache.set(key, lexicon);
  }
  return lexicon;
}

/**
 * Letters available to spell with: each distinct value (usually one letter, but tiles like
 * "qu" have more), with how many tiles have it
 */
export type Letters = Map<string, number>;

/** The values of the tiles, counted */
export function countLetters(
  tiles: Iterable<{ empty: boolean; values: string[] }>,
): Letters {
  const counts: Letters = new Map();
  for (const t of tiles) {
    const v = t.values[0];
    if (!t.empty && v) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  return counts;
}

export type SpellOpts = {
  /** Whether letters can be used any number of times */
  reuse: boolean;
  /** Shortest word to find */
  minLength: number;
  /** Stop after looking at this many nodes, so huge searches stay quick */
  budget: number;
};

/**
 * Every word that can be spelled from the letters, each with the values used to spell it
 * (in order). With `reuse`, letters can be used any number of times
 */
export function* wordsFrom(
  lexicon: Lexicon,
  letters: Letters,
  opts: Partial<SpellOpts> = {},
): Iterable<{ word: string; used: string[] }> {
  const { reuse = false, minLength = 1 } = opts;
  let budget = opts.budget ?? 500_000;
  const counts = new Map(letters);
  const used: string[] = [];
  // a stack of [node, prefix, letters tried at that node] would be faster, but recursion
  // through a generator keeps this readable, and dictionaries keep it shallow
  function* visit(
    node: Node,
    prefix: string,
  ): Iterable<{ word: string; used: string[] }> {
    if (--budget < 0) {
      return;
    }
    if (prefix.length >= minLength && lexicon.isWord(node)) {
      yield { word: prefix, used: [...used] };
    }
    for (const [value, count] of counts) {
      if (count <= 0) {
        continue;
      }
      const next = lexicon.walk(node, value);
      if (next === NONE) {
        continue;
      }
      if (!reuse) {
        counts.set(value, count - 1);
      }
      used.push(value);
      yield* visit(next, prefix + value);
      used.pop();
      if (!reuse) {
        counts.set(value, count);
      }
    }
  }
  yield* visit(lexicon.root, "");
}
