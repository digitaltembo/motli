import { styleText } from "node:util";
import { State } from "@motli/core";
import { help, renderScores, renderTiles, t } from "@motli/cli/src/lib";
import { fit, visibleWidth, wrap } from "./ansi";
import { tuiSay } from "./text";

/** State of the interface itself, separate from the game */
export type UiState = {
  /** Past commands and their results, oldest first */
  log: string[];
  /** Lines scrolled down in the board area */
  scroll: number;
  showHelp: boolean;
  /** Name of the player to hand the keyboard to, hiding private tiles until they're ready */
  handOver?: string;
  /** Text typed so far */
  input: string;
  /** Position of the cursor within the input */
  cursor: number;
  /** In networked games, the player at this screen, whose private tiles are always shown */
  viewer?: number;
  /** Shown above the input while it's someone else's turn, e.g. "Waiting for bob..." */
  waiting?: string;
  /** Time left in timed games, e.g. "1:23", shown in the title bar */
  clock?: string;
};

export function initialUi(): UiState {
  return { log: [], scroll: 0, showHelp: false, input: "", cursor: 0 };
}

export const MIN_PANEL_WIDTH = 32;
const MAX_PANEL_WIDTH = 48;
const GAP = 3;

export type Frame = {
  lines: string[];
  /** Screen row and column (zero-indexed) to leave the cursor at */
  cursor: [row: number, col: number];
  /** Largest useful scroll offset for the board area */
  maxScroll: number;
};

function titleBar(s: State, ui: UiState, width: number) {
  const clock = ui.clock
    ? tuiSay("titleClock", {
        clock: t({ key: "message.timeLeft", opts: { time: ui.clock } }),
      })
    : "";
  const daily = s.daily
    ? tuiSay("titleDaily", { day: s.daily })
    : s.shared
      ? tuiSay("titleShared", {
          number: s.shared.number,
          of: s.shared.of,
          until: new Date(s.shared.until).toLocaleString(),
        })
      : "";
  const title =
    tuiSay("title", { game: s.game ?? tuiSay("untitled") }) + daily + clock;
  const scores = `${renderScores(s)} `;
  const space = Math.max(1, width - visibleWidth(title) - visibleWidth(scores));
  return styleText("inverse", fit(title + " ".repeat(space) + scores, width));
}

/** Current choices, plus prompts that should stay visible until acted on */
function pending(s: State, ui: UiState, width: number): string[] {
  const lines: string[] = [];
  (s.choices ?? []).forEach((choice, i) => {
    lines.push(
      ...wrap(`${styleText("bold", `${i + 1})`)} ${t(choice.label)}`, width),
    );
  });
  if (ui.handOver) {
    lines.push(
      ...wrap(
        styleText(
          "bold",
          t({ key: "message.handOver", opts: { name: ui.handOver } }),
        ),
        width,
      ),
    );
  } else if (s.over) {
    lines.push(styleText("dim", t("message.typeExit")));
  } else if (ui.waiting) {
    lines.push(...wrap(styleText(["dim", "italic"], ui.waiting), width));
  }
  return lines;
}

/** The last `height` lines of the log (wrapped to the width), followed by anything pending */
function logPanel(s: State, ui: UiState, width: number, height: number) {
  const tail = pending(s, ui, width);
  const room = Math.max(0, height - tail.length);
  const log = ui.log.flatMap((line) => wrap(line, width));
  return [...log.slice(Math.max(0, log.length - room)), ...tail].slice(-height);
}

/**
 * Fewest rows the board and log get together, so the log has room even next to
 * small boards
 */
const MIN_BLOCK_HEIGHT = 14;
/** Widest the help text is wrapped to */
const HELP_WIDTH = 80;

const pad = (n: number) => " ".repeat(Math.max(0, n));

/**
 * Lays out the whole screen: a title bar, then the board with the log beside it when
 * there's room (or beneath it otherwise) centered in the space below, a hint line, and the
 * input line lined up with the board
 */
export function composeFrame(
  s: State,
  ui: UiState,
  cols: number,
  rows: number,
): Frame {
  const height = Math.max(1, rows - 3);
  let board: string[];
  if (ui.showHelp) {
    board = wrap(help(s, ui.viewer != null), Math.min(cols, HELP_WIDTH));
  } else {
    board = renderTiles(s, {
      revealPrivate: !ui.handOver,
      width: cols,
      viewer: ui.viewer,
    });
    // drop blank lines at the ends, which only matter for scrolling terminals
    while (board.length > 0 && board[0].trim() === "") {
      board.shift();
    }
    while (board.length > 0 && board[board.length - 1].trim() === "") {
      board.pop();
    }
  }
  const boardWidth = Math.max(0, ...board.map(visibleWidth));
  const sideBySide = cols - boardWidth - GAP >= MIN_PANEL_WIDTH;

  // the block of board and log, which gets centered
  let block: string[];
  let blockWidth: number;
  let maxScroll: number;
  if (sideBySide) {
    const panelWidth = Math.min(MAX_PANEL_WIDTH, cols - boardWidth - GAP);
    const blockHeight = Math.min(
      height,
      Math.max(board.length, MIN_BLOCK_HEIGHT),
    );
    maxScroll = Math.max(0, board.length - blockHeight);
    const scroll = Math.min(ui.scroll, maxScroll);
    // boards shorter than the block are centered in it, beside the full height log
    const offset = Math.floor(
      (blockHeight - Math.min(board.length, blockHeight)) / 2,
    );
    const visible = [
      ...Array.from({ length: offset }).map(() => ""),
      ...board.slice(scroll, scroll + blockHeight),
    ];
    const panel = logPanel(s, ui, panelWidth, blockHeight);
    blockWidth = boardWidth + GAP + panelWidth;
    block = Array.from({ length: blockHeight }).map(
      (_, i) =>
        fit(visible[i] ?? "", boardWidth) +
        pad(GAP) +
        fit(panel[i] ?? "", panelWidth),
    );
  } else {
    // stacked: the board gets the space it needs, but leaves some for the log
    const logHeight = Math.max(
      4,
      Math.min(MIN_BLOCK_HEIGHT, height) - board.length - 1,
    );
    const boardHeight = Math.max(
      0,
      Math.min(board.length, height - logHeight - 1),
    );
    maxScroll = Math.max(0, board.length - boardHeight);
    const scroll = Math.min(ui.scroll, maxScroll);
    const visible = board.slice(scroll, scroll + boardHeight);
    blockWidth = cols;
    // center the board above the full width log
    const boardMargin = Math.floor((cols - boardWidth) / 2);
    block = [
      ...visible.map((line) => pad(boardMargin) + line),
      styleText("dim", "─".repeat(cols)),
      ...logPanel(s, ui, cols, logHeight),
    ];
  }
  if (maxScroll > 0) {
    const scroll = Math.min(ui.scroll, maxScroll);
    const marker = styleText(
      "dim",
      `${scroll > 0 ? "↑" : " "} ${scroll < maxScroll ? "↓" : " "} ${tuiSay("scroll")}`,
    );
    block[0] =
      fit(block[0] ?? "", Math.max(0, blockWidth - visibleWidth(marker) - 1)) +
      " " +
      marker;
    blockWidth = Math.max(blockWidth, visibleWidth(block[0]));
  }

  const left = Math.max(0, Math.floor((cols - blockWidth) / 2));
  const top = Math.max(0, Math.floor((height - block.length) / 2));
  const main = [
    ...Array.from({ length: top }).map(() => ""),
    ...block.map((line) => pad(left) + line),
  ];

  // shorter hints for narrow terminals
  const hintText =
    (["hints", "hintsShort", "hintsShortest"] as const)
      .map((key) => tuiSay(key))
      .find((h) => h.length <= cols) ?? "";
  const hints = styleText(
    "dim",
    fit(pad(Math.floor((cols - hintText.length) / 2)) + hintText, cols),
  );
  const prompt = "> ";
  // keep the cursor on screen if the input is longer than the line
  const promptLeft = Math.min(left, Math.max(0, cols - prompt.length - 20));
  const inputRoom = Math.max(1, cols - promptLeft - prompt.length - 1);
  const start = Math.max(0, ui.cursor - inputRoom);
  const input = ui.input.substring(start, start + inputRoom);

  const lines = [
    titleBar(s, ui, cols),
    ...Array.from({ length: height }).map((_, i) => fit(main[i] ?? "", cols)),
    hints,
    fit(pad(promptLeft) + prompt + input, cols),
  ];
  return {
    lines,
    cursor: [rows - 1, promptLeft + prompt.length + ui.cursor - start],
    maxScroll,
  };
}
