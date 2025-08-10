import { boggle, scrabble } from "@motli/core";
import { parseArgs } from "./parseArgs";
import { repl } from "./repl";
import { loadDictionaryFromFile, loadTilesFromFile } from "./loader";
async function main() {
  const args = await parseArgs();

  if (args.game) {
    switch (args.game) {
      // hey maybe lets start to play
      case "boggle":
        repl(
          boggle(
            await loadDictionaryFromFile(args.dictionary),
            await loadTilesFromFile("bag", args.tiles),
          ),
        );
        break;
      case "scrabble":
        repl(
          scrabble(
            await loadDictionaryFromFile(args.dictionary),
            await loadTilesFromFile("bag", args.tiles),
            true,
          ),
        );
        break;

      // just used for testing whatever I feel like at the time
      case "test": {
        const d = await loadDictionaryFromFile(args.dictionary);
        const t = await loadTilesFromFile("bag", args.tiles);
        console.log({ d, t });
      }
    }
  }
}

main();
