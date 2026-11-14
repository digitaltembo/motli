import { stripVTControlCharacters } from "node:util";

// eslint-disable-next-line no-control-regex -- matching terminal escape codes is the point
const ESCAPE = /^\x1b\[[0-9;?]*[A-Za-z]/;
const RESET = "\x1b[0m";

/** Number of columns the string takes up on screen, ignoring color codes */
export function visibleWidth(s: string): number {
  return [...stripVTControlCharacters(s)].length;
}

/** Cuts the string down to `width` visible columns, keeping (and then closing) color codes */
export function truncate(s: string, width: number): string {
  if (visibleWidth(s) <= width) {
    return s;
  }
  let out = "";
  let visible = 0;
  let i = 0;
  while (i < s.length && visible < width) {
    const escape = ESCAPE.exec(s.substring(i));
    if (escape) {
      out += escape[0];
      i += escape[0].length;
      continue;
    }
    const char = String.fromCodePoint(s.codePointAt(i) as number);
    out += char;
    i += char.length;
    visible++;
  }
  return out + RESET;
}

/** Truncates or pads the string to exactly `width` visible columns */
export function fit(s: string, width: number): string {
  const cut = truncate(s, width);
  return cut + " ".repeat(Math.max(0, width - visibleWidth(cut)));
}

/** Splits text into lines of at most `width` visible columns, breaking on spaces where possible */
export function wrap(s: string, width: number): string[] {
  if (width <= 0) {
    return [];
  }
  const lines: string[] = [];
  for (const paragraph of s.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (visibleWidth(candidate) <= width) {
        line = candidate;
        continue;
      }
      if (line) {
        lines.push(line);
      }
      line = word;
      while (visibleWidth(line) > width) {
        lines.push(truncate(line, width).replace(RESET, ""));
        line = [...stripVTControlCharacters(line)].slice(width).join("");
      }
    }
    lines.push(line);
  }
  return lines;
}
