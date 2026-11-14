import { createInterface } from "node:readline";
import { styleText } from "node:util";
import { NetSession } from "@motli/core";
import { display, renderStatus } from "./display";
import { help } from "./labels";
import { shutdown } from "./net";

/** Plays a networked game line by line, as this surface's player */
export function netRepl(session: NetSession) {
  const state = () => session.state!;

  const prompt = () => {
    if (state().over) {
      return;
    }
    if (session.isMyTurn) {
      process.stdout.write("> ");
    } else {
      console.log(styleText("dim", `Waiting for ${session.currentName}...`));
    }
  };
  const draw = (s = state()) => {
    display(s, true, session.me);
    prompt();
  };

  session.addTypedListener("unhandledCommand", ([command]) => {
    switch (command) {
      case "h":
      case "help":
        console.log(help(state().game));
        break;
      case "e":
      case "exit":
        leave();
        break;
      default:
        console.log(
          styleText("red", `Unknown command /${command}. Try /help.`),
        );
    }
    prompt();
  });
  session.addTypedListener("local", (s) => {
    for (const line of renderStatus(s)) {
      console.log(line);
    }
    prompt();
  });
  session.addTypedListener("play", ({ player, input, mine }) => {
    const s = state();
    if (mine) {
      draw();
      return;
    }
    if (s.simultaneous) {
      // other players' plays are private (e.g. the words they find), and their messages
      // are for them; redraw only when something was announced to everyone
      if ((s.announcements ?? []).length > 0) {
        draw({ ...s, messages: [] });
      }
      return;
    }
    const name = s.players?.[player]?.name;
    console.log(styleText("bold", `\n${name} played: ${input || "(pass)"}`));
    draw();
  });
  session.addTypedListener("left", () => draw());
  session.addTypedListener("error", (message) =>
    console.log(styleText("red", message)),
  );
  let leaving = false;
  const leave = () => {
    if (leaving) {
      return;
    }
    leaving = true;
    session.close();
    // exiting at once would drop the goodbye before it's sent
    void shutdown().then(() => process.exit(0));
  };
  session.addTypedListener("closed", () => {
    if (!leaving) {
      console.log(styleText("red", "Disconnected from the game."));
    }
    leave();
  });

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => session.handleInput(line));
  rl.on("close", leave);
  // Ctrl-C: readline reports it in terminal mode, otherwise it arrives as a signal
  rl.on("SIGINT", leave);
  process.on("SIGINT", leave);

  console.log(help(state().game));
  draw();
}
