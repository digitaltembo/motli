import { handledEvent, runCommand } from "./rules/utils";
import { TypedEventTarget } from "./TypedEventTarget";
import { State } from "./types";

type ReplEventPayloadMap = {
  output: string;
  waiting: null;
  command: [string, string[]];
  unhandledCommand: [string, string[]];
};

export class Repl extends TypedEventTarget<ReplEventPayloadMap> {
  state: State;
  constructor(state: State) {
    super();

    this.state = state;
  }

  handleInput = (line: string) => {
    // typing the number of an offered choice is the same as typing its input
    const trimmed = line.trim();
    const choice = /^\d+$/.test(trimmed)
      ? this.state.choices?.[parseInt(trimmed, 10) - 1]
      : undefined;
    const args = (choice?.input ?? trimmed).split(/\s+/);
    if (args[0].startsWith("/")) {
      this.handleCommand(args[0].substring(1), args.slice(1));
    } else {
      this.handleCommand("enter", args);
    }
    this.dispatchTypedEvent("waiting", null);
  };

  handleCommand = (cmd: string, args: string[]) => {
    this.dispatchTypedEvent("command", [cmd, args]);

    if (handledEvent(this.state, cmd)) {
      this.state = runCommand(this.state, cmd, ...args);
    } else {
      this.dispatchTypedEvent("unhandledCommand", [cmd, args]);
    }
  };
}
