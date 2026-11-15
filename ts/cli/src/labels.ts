import type { GameInfo } from "@motli/core";
import { say } from "./text";

export { t } from "@motli/core";

/** How to play the game, as its definition describes it, and the commands every game has */
export function help(state?: { info?: GameInfo }) {
  return [state?.info?.instructions, say("play.commands")]
    .filter(Boolean)
    .join("\n\n");
}
