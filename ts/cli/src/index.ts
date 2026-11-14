import { parseArgs } from "./parseArgs";
import { repl } from "./repl";
import { netRepl } from "./netRepl";
import { createGame } from "./games";
import { loadDictionaryFromFile, loadTilesFromFile } from "./loader";
import { startNetSession, waitForPlayers } from "./net";

async function main() {
  const args = await parseArgs();

  // just used for testing whatever I feel like at the time
  if (args.game === "test") {
    console.log({
      dictionary: await loadDictionaryFromFile(args.dictionary),
      tiles: args.tiles && (await loadTilesFromFile("bag", args.tiles)),
    });
    return;
  }
  if (args.host != null || args.join != null) {
    netRepl(await waitForPlayers(await startNetSession(args), args));
    return;
  }
  repl(await createGame(args));
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
