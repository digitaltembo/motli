import test, { suite, TestContext } from "node:test";
import { ConciseDictionary, DictionaryFile } from "./Dictionary";
import { Dictionary } from "./types";

function testSearch(
  desctiption: string,
  dictionary: Dictionary,
  word: string,
  isContained: boolean
) {
  test(`Can${
    isContained ? "" : "not"
  } find ${word} in ${desctiption}`, (t: TestContext) => {
    // console.log(actual); // easier to see the letters expected
    t.assert.strictEqual(dictionary.contains(word), isContained);
  });
}

const simpleDictionary = new ConciseDictionary({
  categories: {},
  words: ["a", "bee", "sea"],
});
const categorizedDictionary = new ConciseDictionary({
  categories: { "1": "letter", "2": "noun" },
  words: ["a", 1, 2, "bee", 2, "sea", 2],
});
const filteredDictionary = categorizedDictionary.subDictionary(
  (w) => w.categories?.includes(1) ?? false
);

suite("Simple ConciseDictionary search", () => {
  for (const w of ["a", "bee", "sea"]) {
    testSearch("simple dictionary", simpleDictionary, w, true);
  }
  testSearch("simple dictionary", simpleDictionary, "zebra", false);
});

suite("Categorized ConcisedDictionary search", () => {
  for (const w of ["a", "bee", "sea"]) {
    testSearch("categorized dictionary", categorizedDictionary, w, true);
  }
  testSearch("categorized dictionary", categorizedDictionary, "zebra", false);
});

suite("Filtered ConcisedDictionary search", () => {
  for (const w of ["a", "bee", "sea"]) {
    // we filtered everything out but "a"
    testSearch("filtered dictionary", filteredDictionary, w, w === "a");
  }
  testSearch("filtered dictionary", filteredDictionary, "zebra", false);
});
