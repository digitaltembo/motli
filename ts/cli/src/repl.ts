import type { State } from "@motli/core";
import { createInterface } from "node:readline";

export function repl(state: State) {
  function handleCommand(command: string, args: string[]) {
    switch (command) {
      case "s":
        console.log(state);
        break;
      case "e":
      case "exit":
        console.log("byebye!");
        process.exit(0);
        break;
      default: {
        let handled = false;
        for (const rule of state.rules) {
          if (rule.handledEvents.has(command)) {
            handled = true;
            const update = rule.handle(command, state, ...args);
            if (update === false) {
              console.log("well dang couldn't apply rule");
            } else {
              state = update;
            }
          }
        }
        if (!handled) {
          console.log(`Command not parsed: ${command}`);
        }
      }
    }
  }

  const rl = createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  rl.on("line", (line) => {
    const args = line.split(" ");
    if (args[0].startsWith("/")) {
      handleCommand(args[0].substring(1), args.slice(1));
    } else {
      handleCommand("enter", args);
    }
    process.stdout.write("> ");
  });

  process.stdout.write("> ");
}
