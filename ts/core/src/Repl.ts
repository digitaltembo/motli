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
    const args = line.split(" ");
    if (args[0].startsWith("/")) {
      this.handleCommand(args[0].substring(1), args.slice(1));
    } else {
      this.handleCommand("enter", args);
    }

    this.dispatchTypedEvent("waiting", null);
  };

  handleCommand = (cmd: string, args: string[]) => {
    this.dispatchTypedEvent("command", [cmd, args]);
    let handled = false;
    for (const rule of this.state.rules) {
      if (rule.handledEvents.has(cmd)) {
        handled = true;
        this.state = rule.handle(cmd, this.state, ...args);
      }
    }
    if (!handled) {
      this.dispatchTypedEvent("unhandledCommand", [cmd, args]);
    }
  };
}
