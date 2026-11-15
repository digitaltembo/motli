/**
 * Text shown to players, kept apart from the code in JSON files: what the rules and online
 * play say (text/en.json, by key) here, and each surface's own text in its own files
 */
import type { Label } from "./types";
import en from "./text/en.json";

/** What the rules and online play say, by key: `{name}` is filled in from the label's opts */
export const MESSAGES: Record<string, string> = en;

/**
 * A piece of text: a template, or one for each plural form, chosen by the `count` value
 * (`one` when it's 1, `other` otherwise)
 */
export type Text = string | { one: string; other: string };

/** The template a text uses for these values */
export function form(text: Text, values: Record<string, unknown> = {}): string {
  if (typeof text === "string") {
    return text;
  }
  return Number(values.count) === 1 ? text.one : text.other;
}

/** Fills `{name}` in a text with values (left as is for any not given) */
export function fill(text: Text, values: Record<string, unknown> = {}): string {
  return form(text, values).replace(/\{(\w+)\}/g, (match, name: string) =>
    values[name] == null ? match : `${values[name]}`,
  );
}

/** The text for a label from the rules, e.g. invalid.notWords, or its key if there's none */
export function t(label: Label): string {
  const key = typeof label === "string" ? label : label.key;
  const opts = typeof label === "string" ? {} : (label.opts ?? {});
  return fill(MESSAGES[key] ?? key, opts);
}
