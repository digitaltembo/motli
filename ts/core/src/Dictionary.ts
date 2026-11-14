import { Word, Dictionary, Label, WordCategory } from "./types";
import { uuid } from "./uuid";

/** type of the JSON dictionary files exported by the go/corpus --dictionary tool */
export type DictionaryFile = {
  /** Record */
  categories: Record<string, string>;
  /**
   * Alphabetically sorted list of words, each word separated by
   * a list of word category indices
   * @example ["aa",1,4,"abc",9]
   **/
  words: (string | number)[];
};
/** Dictionary created from a file export */
export class ConciseDictionary implements Dictionary {
  file: DictionaryFile;
  filter?: (w: Word) => boolean;
  constructor(file: DictionaryFile, filter?: (w: Word) => boolean) {
    this.file = file;
    this.filter = filter;
  }

  contains = (s: string) => {
    // Need to do a binary search over the words
    let [min, max] = [0, this.file.words.length];
    let foundIndex = null;
    while (foundIndex == null) {
      if (max - min < 2) {
        const [minWord, minIndex] = this.wordAtIndex(min);
        if (minWord === s) {
          foundIndex = minIndex;
          break;
        }
        const [maxWord, maxIndex] = this.wordAtIndex(max);
        if (maxWord === s) {
          foundIndex = maxIndex;
          break;
        }
        return false;
      }
      const middle = Math.floor((max - min) / 2 + min);
      const [w, i] = this.wordAtIndex(middle);
      if (w === s) {
        foundIndex = i;
        break;
      }
      if (w < s) {
        min = middle;
      } else {
        max = middle;
      }
    }
    if (this.filter == null) {
      return true;
    }
    const word: Word = {
      word: this.file.words[foundIndex] as string,
      categories: this.categoriesAtIndex(foundIndex + 1),
    };
    return this.filter(word);
  };

  subDictionary = (predicate: (w: Word) => boolean) => {
    const filter = this.filter;
    return new ConciseDictionary(
      this.file,
      filter ? (w) => filter(w) && predicate(w) : predicate,
    ) as Dictionary;
  };

  *allWords(): Iterable<Word> {
    const words = this.file.words;
    for (let i = 0; i < words.length; i++) {
      if (typeof words[i] !== "string") {
        continue;
      }
      const word: Word = {
        word: words[i] as string,
        categories: this.categoriesAtIndex(i + 1),
      };
      if (this.filter == null || this.filter(word)) {
        yield word;
      }
    }
  }

  categoryLabel = (cat: WordCategory): Label | null => {
    return cat in this.file.categories ? this.file.categories[cat] : null;
  };

  private wordAtIndex = (i: number): [string, number] => {
    if (i >= this.file.words.length) {
      i = this.file.words.length - 1;
    }
    if (i < 0) {
      i = 0;
    }
    while (typeof this.file.words[i] !== "string" && i >= 0) {
      i--;
    }
    const index = i;
    const word = this.file.words[i] as string;

    return [word, index];
  };

  private categoriesAtIndex = (i: number): number[] => {
    const categories: number[] = [];
    while (typeof this.file.words[i] === "number") {
      categories.push(this.file.words[i] as number);
      i++;
    }
    return categories;
  };
}
export class BasicDictionary implements Dictionary {
  id: string;
  words: Word[];

  constructor(words: Word[]) {
    this.id = uuid();
    this.words = words;
  }

  contains = (s: string) => {
    return this.words.some((w) => w.word === s);
  };

  *allWords(): Iterable<Word> {
    yield* this.words;
  }

  subDictionary = (predicate: (w: Word) => boolean) => {
    return new BasicDictionary(this.words.filter(predicate)) as Dictionary;
  };

  categoryLabel = (_: WordCategory): Label | null => {
    return null;
  };
}
