import { computerMove, Repl, type State } from "@motli/core";
import { createInterface } from "node:readline";
import { display } from "./display";
import { styleText } from "node:util";
import { help, t } from "./labels";
import { say } from "./text";

/** What the computer would play, for /suggest */
export function suggestion(s: State, player?: number) {
  const move = computerMove(s, { player });
  return move
    ? say("play.suggest", { input: move.input || say("play.passed") })
    : say("play.noSuggestion");
}

/** @param restart creates the game afresh, for /replay */
export function repl(state: State, restart?: () => State) {
  const r = new Repl(state, restart);
  r.addTypedListener("unhandledCommand", ([command, _args]) => {
    switch (command) {
      case "h":
      case "help":
        console.log(help(r.state));
        break;
      case "suggest":
        console.log(suggestion(r.state));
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
  r.addTypedListener("replay", (s) => {
    console.log(help(s));
    // in hot-seat multiplayer, hand over to whoever starts, whoever it is
    shownTurn = undefined;
  });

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

  console.log(help(state));
  draw();
}
