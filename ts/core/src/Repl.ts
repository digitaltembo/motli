import { evaluateEvent, handledEvent } from "./rules/utils";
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

    if (handledEvent(this.state, cmd)) {
      this.state = evaluateEvent(this.state, cmd, ...args);
    } else {
      this.dispatchTypedEvent("unhandledCommand", [cmd, args]);
    }
  };
}
