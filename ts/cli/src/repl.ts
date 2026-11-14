import { Repl, type State } from "@motli/core";
import { createInterface } from "node:readline";
import { display } from "./display";
import { styleText } from "node:util";
import { help, t } from "./labels";

export function repl(state: State) {
  const r = new Repl(state);
  r.addTypedListener("unhandledCommand", ([command, _args]) => {
    switch (command) {
      case "h":
      case "help":
        console.log(help(r.state.game));
        break;
      case "s":
      case "state":
        console.log(r.state);
        break;
      case "e":
      case "exit":
        process.exit(0);
        break;
    }
  });

  // in hot-seat multiplayer, hide the next player's rack until they're at the keyboard
  let shownTurn = state.turn;
  let handingOver = false;

  function draw() {
    const turn = r.state.turn;
    const hasPrivate = r.state.tileSets.some((set) => set.display?.private);
    if (r.state.players && hasPrivate && turn !== shownTurn && !r.state.over) {
      display(r.state, false);
      const name = r.state.players[turn ?? 0].name;
      console.log(
        styleText("bold", t({ key: "message.handOver", opts: { name } })),
      );
      shownTurn = turn;
      handingOver = true;
      return;
    }
    shownTurn = turn;
    display(r.state);
    process.stdout.write("> ");
  }
  r.addTypedListener("waiting", draw);

  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  rl.on("line", (line) => {
    if (handingOver) {
      handingOver = false;
      console.clear();
      draw();
      return;
    }
    r.handleInput(line);
  });

  console.log(help(state.game));
  draw();
}
