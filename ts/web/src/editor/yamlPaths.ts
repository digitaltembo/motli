/**
 * Where things are in a game file's YAML, without a full YAML parser: game files are block
 * maps (with a few flow maps and lists as values), so indentation says where each key is.
 * Used to put problems on their lines, and to know what the cursor is in
 */

export type LineInfo = {
  /** The keys leading to this line: to the key on it, or what it's inside */
  path: string[];
  /** The key the line starts with, if any */
  key?: string;
  /** Where the key starts (or the text, for lines without one) */
  indent: number;
  /** Whether the key has nothing after it, so what follows is inside it */
  opens: boolean;
};

const KEY =
  /^(\s*)(?:- +)?("[^"]*"|'[^']*'|[^\s:#'"{[-][^:#]*?)\s*:(?:\s+(.*))?$/;

/** What every line of the YAML is, in order */
export function lineInfo(text: string): LineInfo[] {
  const lines = text.split("\n");
  const stack: { indent: number; key: string }[] = [];
  const out: LineInfo[] = [];
  /** Inside a block scalar (| or >), every line indented past this is text */
  let scalarIndent: number | undefined;
  for (const line of lines) {
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (scalarIndent != null) {
      if (trimmed === "" || indent > scalarIndent) {
        out.push({ path: stack.map((s) => s.key), indent, opens: false });
        continue;
      }
      scalarIndent = undefined;
    }
    if (trimmed === "" || trimmed.startsWith("#")) {
      out.push({ path: stack.map((s) => s.key), indent: -1, opens: false });
      continue;
    }
    const m = KEY.exec(line);
    if (m == null) {
      out.push({ path: stack.map((s) => s.key), indent, opens: false });
      continue;
    }
    const keyIndent = line.indexOf(m[2]);
    const key = m[2].replace(/^["']|["']$/g, "");
    while (stack.length && stack[stack.length - 1].indent >= keyIndent) {
      stack.pop();
    }
    stack.push({ indent: keyIndent, key });
    const value = (m[3] ?? "").replace(/(^|\s)#.*$/, "").trim();
    if (/^[|>]/.test(value)) {
      scalarIndent = keyIndent;
    }
    out.push({
      path: stack.map((s) => s.key),
      key,
      indent: keyIndent,
      opens: value === "",
    });
  }
  return out;
}

/** The line (0-based) of a path's key, or of the nearest of its parents that's written */
export function lineOf(lines: LineInfo[], path: string[]): number | undefined {
  for (let length = path.length; length > 0; length--) {
    const want = path.slice(0, length).join("\u0000");
    const i = lines.findIndex(
      (l) => l.key != null && l.path.join("\u0000") === want,
    );
    if (i >= 0) {
      return i;
    }
  }
  return undefined;
}

export type CursorContext = {
  /** The key the cursor's on, if any, with its path */
  path?: string[];
  /** Where keys typed at the cursor would go: the map the cursor is in */
  parent: string[];
  /** The indentation for a key inserted there */
  indent: number;
  /** Whether a key inserted there fills the cursor's (blank) line, rather than a new one */
  fillLine: boolean;
};

/** What the cursor's in, on a line (0-based) at a column */
export function cursorContext(
  lines: LineInfo[],
  text: string,
  line: number,
  column: number,
): CursorContext {
  const raw = text.split("\n")[line] ?? "";
  const info = lines[line];
  if (info?.key != null) {
    // on a key: things go inside it, if it's open, or beside it otherwise
    return info.opens
      ? {
          path: info.path,
          parent: info.path,
          indent: info.indent + 2,
          fillLine: false,
        }
      : {
          path: info.path,
          parent: info.path.slice(0, -1),
          indent: info.indent,
          fillLine: false,
        };
  }
  // a blank (or unfinished) line: in whatever's above it and less indented
  const indent =
    raw.trim() === "" ? column : raw.length - raw.trimStart().length;
  for (let i = line - 1; i >= 0; i--) {
    const above = lines[i];
    if (above.key != null && above.indent < indent && above.opens) {
      return { parent: above.path, indent, fillLine: raw.trim() === "" };
    }
    if (above.key != null && above.indent < indent) {
      break;
    }
  }
  return {
    parent: [],
    indent: raw.trim() === "" ? 0 : indent,
    fillLine: raw.trim() === "",
  };
}
