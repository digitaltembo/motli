import { parseArgs } from "./parseArgs";
import { repl } from "./repl";
import { netRepl } from "./netRepl";
import { gameStarter, listGames, shareToFile } from "./games";
import { loadDictionaryFromFile, loadTilesFromFile } from "./loader";
import { playsOnline, startNetSession, waitForPlayers } from "./net";

async function main() {
  const args = await parseArgs();
  if (args.list) {
    console.log(listGames());
    return;
  }

  if (args.share != null) {
    console.log(await shareToFile({ ...args, share: args.share }));
    return;
  }

  // just used for testing whatever I feel like at the time
  if (args.game === "test") {
    console.log({
      dictionary: await loadDictionaryFromFile(args.dictionary),
      tiles: args.tiles && (await loadTilesFromFile("bag", args.tiles)),
    });
    return;
  }
  if (playsOnline(args)) {
    netRepl(await waitForPlayers(await startNetSession(args), args));
    return;
  }
  const start = await gameStarter(args);
  repl(start(), start);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
