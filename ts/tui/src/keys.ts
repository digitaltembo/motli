import { UiState } from "./layout";

/** A key press, as emitted by node's readline.emitKeypressEvents */
export type Key = {
  name?: string;
  sequence?: string;
  ctrl?: boolean;
  meta?: boolean;
};

export type KeyResult = {
  ui: UiState;
  /** A line the player submitted */
  submit?: string;
  quit?: boolean;
};

export type History = { lines: string[]; index: number };

/**
 * Applies a key press to the input line: typing and editing, history, and scrolling
 * @param pageSize how many lines PgUp/PgDn scroll
 */
export function handleKey(
  ui: UiState,
  key: Key,
  history: History,
  pageSize: number,
  maxScroll: number,
): KeyResult {
  const { input, cursor } = ui;
  const set = (input: string, cursor: number): KeyResult => ({
    ui: { ...ui, input, cursor },
  });

  if (key.ctrl && (key.name === "c" || key.name === "d")) {
    return { ui, quit: true };
  }
  switch (key.name) {
    case "return":
    case "enter": {
      if (input.trim() !== "") {
        history.lines.push(input);
      }
      history.index = history.lines.length;
      return { ui: { ...ui, input: "", cursor: 0 }, submit: input };
    }
    case "backspace":
      return cursor > 0
        ? set(input.slice(0, cursor - 1) + input.slice(cursor), cursor - 1)
        : { ui };
    case "delete":
      return set(input.slice(0, cursor) + input.slice(cursor + 1), cursor);
    case "left":
      return set(input, Math.max(0, cursor - 1));
    case "right":
      return set(input, Math.min(input.length, cursor + 1));
    case "home":
      return set(input, 0);
    case "end":
      return set(input, input.length);
    case "up":
    case "down": {
      const index = Math.max(
        0,
        Math.min(
          history.lines.length,
          history.index + (key.name === "up" ? -1 : 1),
        ),
      );
      history.index = index;
      const line = history.lines[index] ?? "";
      return set(line, line.length);
    }
    case "pageup":
      return { ui: { ...ui, scroll: Math.max(0, ui.scroll - pageSize) } };
    case "pagedown":
      return {
        ui: { ...ui, scroll: Math.min(maxScroll, ui.scroll + pageSize) },
      };
  }
  if (key.ctrl) {
    switch (key.name) {
      case "a":
        return set(input, 0);
      case "e":
        return set(input, input.length);
      case "u":
        return set("", 0);
    }
    return { ui };
  }
  const char = key.sequence ?? "";
  if (char.length > 0 && !key.meta && [...char].every((c) => c >= " ")) {
    return set(
      input.slice(0, cursor) + char + input.slice(cursor),
      cursor + char.length,
    );
  }
  return { ui };
}
