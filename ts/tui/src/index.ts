import {
  gameStarter,
  parseArgs,
  playsOnline,
  shareToFile,
  startNetSession,
  waitForPlayers,
} from "@motli/cli/src/lib";
import { runTui } from "./app";
import { tuiSay } from "./text";

async function main() {
  const args = await parseArgs();
  if (args.share != null) {
    console.log(await shareToFile({ ...args, share: args.share }));
    return;
  }
  if (args.game === "test") {
    console.error(tuiSay("testGame"));
    process.exit(1);
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(tuiSay("needsTerminal"));
    process.exit(1);
  }
  if (playsOnline(args)) {
    // the lobby is shown as plain text, then the game full screen once everyone's here
    runTui(await waitForPlayers(await startNetSession(args), args));
    return;
  }
  const start = await gameStarter(args);
  runTui(start(), start);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
