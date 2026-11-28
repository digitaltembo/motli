import { createInterface } from "node:readline";
import { styleText } from "node:util";
import { ChatEvent, NetSession } from "@motli/core";
import { display, renderStatus } from "./display";
import { help, t } from "./labels";
import { shutdown } from "./net";
import { suggestion } from "./repl";
import { say } from "./text";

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
      console.log(
        styleText("dim", say("play.waitingFor", { name: session.currentName })),
      );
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
        console.log(help(state(), true));
        break;
      case "suggest":
        console.log(suggestion(state(), session.me));
        break;
      case "e":
      case "exit":
        leave();
        break;
      default:
        console.log(styleText("red", say("play.unknownCommand", { command })));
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
    console.log(
      styleText(
        "bold",
        `\n${say("play.played", { name, input: input || say("play.passed") })}`,
      ),
    );
    draw();
  });
  session.addTypedListener("left", () => draw());
  session.addTypedListener("chat", (chat) => {
    console.log(styleText("cyan", chatLine(chat)));
    prompt();
  });
  // a replay: the game starts again
  session.addTypedListener("start", (s) => {
    console.log(`\n${say("play.replayed")}\n\n${help(s, true)}`);
    draw(s);
  });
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
      console.log(styleText("red", t("invalid.disconnected")));
    }
    leave();
  });

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => session.handleInput(line));
  rl.on("close", leave);
  // Ctrl-C: readline reports it in terminal mode, otherwise it arrives as a signal
  rl.on("SIGINT", leave);
  process.on("SIGINT", leave);

  console.log(help(state(), true));
  draw();
}

/** A chat message, as shown to this surface's player */
export function chatLine({ from, text, to, mine }: ChatEvent) {
  return to == null
    ? say("play.chat", { name: from, text })
    : mine
      ? say("play.chatTo", { name: to, text })
      : say("play.chatFrom", { name: from, text });
}
