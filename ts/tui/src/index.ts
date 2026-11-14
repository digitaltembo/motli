import {
  createGame,
  parseArgs,
  startNetSession,
  waitForPlayers,
} from "@motli/cli/src/lib";
import { runTui } from "./app";

async function main() {
  const args = await parseArgs();
  if (args.game === "test") {
    console.error("The test game is only available in the cli");
    process.exit(1);
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      "The TUI needs an interactive terminal. To pipe input in, use the cli instead (npm run cli).",
    );
    process.exit(1);
  }
  if (args.host != null || args.join != null) {
    // the lobby is shown as plain text, then the game full screen once everyone's here
    runTui(await waitForPlayers(await startNetSession(args), args));
    return;
  }
  runTui(await createGame(args));
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
