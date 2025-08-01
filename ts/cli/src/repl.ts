import { Repl, type State } from "@motli/core";
import { createInterface } from "node:readline";
import { display } from "./display";

export function repl(state: State) {
  const r = new Repl(state);
  r.addTypedListener("unhandledCommand", ([command, _args]) => {
    switch (command) {
      case "s":
      case "state":
        console.log(state);
        break;
      case "e":
      case "exit":
        process.exit(0);
        break;
    }
  });

  function draw() {
    display(r.state);
    process.stdout.write("> ");
  }
  r.addTypedListener("waiting", draw);

  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  rl.on("line", r.handleInput);

  draw();
}
