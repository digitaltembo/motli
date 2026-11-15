import { handledEvent, runCommand } from "./rules/utils";
import { TypedEventTarget } from "./TypedEventTarget";
import { State } from "./types";

type ReplEventPayloadMap = {
  output: string;
  waiting: null;
  command: [string, string[]];
  unhandledCommand: [string, string[]];
  /** The game was started again with /replay: the new game */
  replay: State;
};

export class Repl extends TypedEventTarget<ReplEventPayloadMap> {
  state: State;
  /**
   * @param restart creates the game afresh (the same settings and players, new randomness),
   *   for /replay once it's over. Without it, /replay is left to the surface
   */
  constructor(
    state: State,
    private restart?: () => State,
  ) {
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
    } else if (cmd === "replay" && this.restart) {
      if (this.state.over) {
        this.state = this.restart();
        this.dispatchTypedEvent("replay", this.state);
      } else {
        this.state = {
          ...this.state,
          messages: [],
          choices: undefined,
          invalidities: [{ label: "invalid.notOver" }],
        };
      }
    } else {
      this.dispatchTypedEvent("unhandledCommand", [cmd, args]);
    }
  };
}
