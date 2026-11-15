/** The TUI's own text, kept in text/en.json (it shares the cli's, and what the games say is core's) */
import { fill } from "@motli/core";
import en from "./text/en.json";

export type TuiTextKey = keyof typeof en;

/** The TUI's text for a key, with `{name}`s filled in from values */
export function tuiSay(
  key: TuiTextKey,
  values?: Record<string, unknown>,
): string {
  return fill(en[key], values);
}
