import { boggle } from "@motli/core";
import { parseArgs } from "./parseArgs";
import { repl } from "./repl";
import { loadDictionaryFromFile, loadTilesFromFile } from "./loader";
async function main() {
  const args = await parseArgs();

  if (args.game) {
    switch (args.game) {
      case "boggle":
        repl(
          boggle(
            await loadDictionaryFromFile(args.dictionary),
            await loadTilesFromFile(args.tiles)
          )
        );
      case "test":
        const d = await loadDictionaryFromFile(args.dictionary);
        const t = await loadTilesFromFile(args.tiles);
    }
  }
}

main();
