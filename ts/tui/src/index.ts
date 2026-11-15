import {
  gameStarter,
  parseArgs,
  startNetSession,
  waitForPlayers,
} from "@motli/cli/src/lib";
import { runTui } from "./app";
import { tuiSay } from "./text";

async function main() {
  const args = await parseArgs();
  if (args.game === "test") {
    console.error(tuiSay("testGame"));
    process.exit(1);
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(tuiSay("needsTerminal"));
    process.exit(1);
  }
  if (args.host != null || args.join != null || args.computers > 0) {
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
