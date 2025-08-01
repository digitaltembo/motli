import { Repl, type State } from "@motli/core";
import { createInterface } from "node:readline";

export function repl(state: State) {
  const r = new Repl(state);
  r.addTypedListener("unhandledCommand", ([command, args]) => {
    switch (command) {
      case "s":
        console.log(state);
        break;
      case "e":
      case "exit":
        process.exit(0);
        break;
    }
  });

  r.addTypedListener("waiting", () => process.stdout.write("> "));

  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });
  rl.on("line", r.handleInput);

  process.stdout.write("> ");
}
