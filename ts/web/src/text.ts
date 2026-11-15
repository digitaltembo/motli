/** The web's own text, kept in text/en.json (what the games say is core's) */
import { createElement, Fragment, ReactNode } from "react";
import { fill, form } from "@motli/core";
import en from "./text/en.json";

export type TextKey = keyof typeof en;

/** The web's text for a key, with `{name}`s filled in from values */
export function say(key: TextKey, values?: Record<string, unknown>): string {
  return fill(en[key], values);
}

/** Like say, with values that can be elements (e.g. a bold score) */
export function sayNodes(
  key: TextKey,
  values: Record<string, ReactNode>,
): ReactNode {
  // split with a capturing group: text, then a name, then text, and so on
  const parts = form(en[key], values)
    .split(/\{(\w+)\}/)
    .map((part, i) =>
      i % 2 === 0 ? part : part in values ? values[part] : `{${part}}`,
    );
  return createElement(Fragment, null, ...parts);
}
