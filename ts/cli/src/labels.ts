import type { GameInfo } from "@motli/core";
import { say } from "./text";

export { t } from "@motli/core";

/**
 * How to play the game, as its definition describes it, and the commands every game has
 * (and, online, the chat commands)
 */
export function help(
  state?: {
    info?: GameInfo;
    daily?: string;
    shared?: { number: number; of: number; until: string };
  },
  online = false,
) {
  return [
    state?.daily && say("play.daily", { day: state.daily }),
    state?.shared &&
      say("play.shared", {
        number: state.shared.number,
        of: state.shared.of,
        until: new Date(state.shared.until).toLocaleString(),
      }),
    state?.info?.instructions,
    say("play.commands"),
    online && say("play.chatCommands"),
  ]
    .filter(Boolean)
    .join("\n\n");
}
