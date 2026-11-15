/** The terminals' own text, kept in text/en.json (what the games say is core's) */
import { fill } from "@motli/core";
import en from "./text/en.json";

export type TextKey = keyof typeof en;

/** The terminals' text for a key, with `{name}`s filled in from values */
export function say(key: TextKey, values?: Record<string, unknown>): string {
  return fill(en[key], values);
}
