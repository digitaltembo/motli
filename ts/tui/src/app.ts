import { emitKeypressEvents } from "node:readline";
import { styleText } from "node:util";
import { handledEvent, NetSession, Repl, State } from "@motli/core";
import { chatLine, say, shutdown, suggestion, t } from "@motli/cli/src/lib";
import { tuiSay } from "./text";
import { composeFrame, initialUi, UiState } from "./layout";
import { handleKey, History, Key } from "./keys";

const ENTER_ALT_SCREEN = "\x1b[?1049h";
const LEAVE_ALT_SCREEN = "\x1b[?1049l";
const SHOW_CURSOR = "\x1b[?25h";
const HIDE_CURSOR = "\x1b[?25l";
const MAX_LOG = 500;

/** Whether the game hides some tiles from players who aren't currently up */
function hasPrivateTiles(s: State) {
  return s.tileSets.some((set) => set.display?.private);
}

function addToLog(ui: UiState, ...lines: string[]): UiState {
  return { ...ui, log: [...ui.log, ...lines].slice(-MAX_LOG) };
}

/** Adds the result of a command (its messages and problems) to the log */
function logResult(ui: UiState, s: State): UiState {
  return addToLog(
    ui,
    ...[...(s.messages ?? []), ...(s.announcements ?? [])].map((m) =>
      styleText("green", t(m)),
    ),
    ...s.invalidities.map(({ label }) => styleText("red", t(label))),
  );
}

/**
 * Plays the game full screen in the terminal until the player quits: either a game on this
 * computer (a state, played hot seat if multiplayer), or one player's seat in a networked
 * game (a started session)
 */
export function runTui(game: State | NetSession, restart?: () => State) {
  const stdin = process.stdin;
  const stdout = process.stdout;
  if (!stdin.isTTY || !stdout.isTTY) {
    console.error(tuiSay("needsTerminal"));
    process.exit(1);
  }

  const net = game instanceof NetSession ? game : undefined;
  const repl = net ?? new Repl(game as State, restart);
  const initial = repl.state as State;
  const state = () => repl.state as State;
  let ui: UiState = {
    ...initialUi(),
    log: [styleText("dim", tuiSay("howToPlay"))],
    viewer: net?.me,
  };
  const history: History = { lines: [], index: 0 };
  let shownTurn = initial.turn;
  let maxScroll = 0;

  const restore = () => {
    stdout.write(SHOW_CURSOR + LEAVE_ALT_SCREEN);
    if (stdin.isTTY) {
      stdin.setRawMode(false);
    }
  };
  const quit = () => {
    net?.close();
    restore();
    // let networked peers hear that this player left
    void shutdown().then(() => process.exit(0));
  };
  const waiting = () =>
    net && !net.isMyTurn && !state().over
      ? say("play.waitingFor", { name: net.currentName })
      : undefined;
  ui = { ...ui, waiting: waiting() };
  process.on("exit", restore);

  const onUnhandled = ([command]: [string, string[]]) => {
    switch (command) {
      case "h":
      case "help":
        ui = { ...ui, showHelp: true };
        break;
      case "suggest":
        ui = addToLog(ui, styleText("cyan", suggestion(state(), net?.me)));
        break;
      case "e":
      case "exit":
      case "q":
      case "quit":
        quit();
        break;
      default:
        ui = addToLog(
          ui,
          styleText("red", say("play.unknownCommand", { command })),
        );
    }
  };
  if (net) {
    net.addTypedListener("unhandledCommand", onUnhandled);
  } else {
    (repl as Repl).addTypedListener("unhandledCommand", onUnhandled);
    (repl as Repl).addTypedListener("replay", () => {
      ui = addToLog(ui, styleText("dim", tuiSay("replayed")));
      // in hot-seat multiplayer, hand over to whoever starts, whoever it is
      shownTurn = undefined;
    });
  }

  /** Time left in timed games, by the game's clock (shared, in networked games) */
  const timeLeft = () => {
    const s = state();
    if (s.endsAt == null || s.over) {
      return undefined;
    }
    const ms = s.endsAt - (net ? net.elapsed() : Date.now());
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
  };

  const draw = () => {
    ui = { ...ui, clock: timeLeft() };
    // leave the last column free, so writing the bottom right corner can't scroll the screen
    const cols = Math.max(20, (stdout.columns || 80) - 1);
    const rows = Math.max(8, stdout.rows || 24);
    const frame = composeFrame(state(), ui, cols, rows);
    maxScroll = frame.maxScroll;
    const [row, col] = frame.cursor;
    stdout.write(
      HIDE_CURSOR +
        frame.lines.map((line, i) => `\x1b[${i + 1};1H${line}\x1b[K`).join("") +
        `\x1b[${row + 1};${col + 1}H` +
        SHOW_CURSOR,
    );
  };

  const submit = (line: string) => {
    if (ui.handOver) {
      // the next player is at the keyboard; anything typed just reveals their tiles
      ui = { ...ui, handOver: undefined };
      return;
    }
    ui = addToLog(
      { ...ui, showHelp: false, scroll: 0 },
      styleText(
        "dim",
        tuiSay("typed", { line: line.trim() || tuiSay("typedNothing") }),
      ),
    );
    const before = state();
    try {
      repl.handleInput(line);
    } catch (e) {
      ui = addToLog(ui, styleText("red", `Error: ${(e as Error).message}`));
      return;
    }
    if (net) {
      // results arrive as session events
      return;
    }
    const s = state();
    if (s === before) {
      // not a game command (e.g. /help), so there are no results to log
      return;
    }
    ui = logResult(ui, s);
    if (s.players && s.turn !== shownTurn && !s.over && hasPrivateTiles(s)) {
      ui = { ...ui, handOver: s.players[s.turn ?? 0].name };
    }
    shownTurn = s.turn;
  };

  if (net) {
    const update = (lines: string[] = []) => {
      ui = addToLog(logResult(ui, state()), ...lines);
      ui = { ...ui, waiting: waiting() };
      draw();
    };
    net.addTypedListener("local", () => update());
    // a replay: the game starts again
    net.addTypedListener("start", () => {
      ui = addToLog(ui, styleText("dim", tuiSay("replayed")));
      update();
    });
    net.addTypedListener("play", ({ player, input, mine }) => {
      const s = state();
      if (!mine && s.simultaneous) {
        // other players' plays are private (e.g. the words they find), and their
        // messages are for them: only log what's announced to everyone
        ui = addToLog(
          ui,
          ...(s.announcements ?? []).map((m) => styleText("green", t(m))),
        );
        draw();
        return;
      }
      if (!mine) {
        const name = state().players?.[player]?.name ?? "";
        ui = addToLog(
          ui,
          styleText(
            "bold",
            say("play.played", { name, input: input || say("play.passed") }),
          ),
        );
      }
      update();
    });
    net.addTypedListener("left", () => update());
    net.addTypedListener("chat", (chat) => {
      ui = addToLog(ui, styleText("cyan", chatLine(chat)));
      draw();
    });
    net.addTypedListener("error", (message) =>
      update([styleText("red", message)]),
    );
    net.addTypedListener("closed", () => {
      ui = addToLog(ui, styleText("red", t("invalid.disconnected")));
      ui = { ...ui, waiting: undefined };
      draw();
    });
  }

  stdout.write(ENTER_ALT_SCREEN + "\x1b[2J");
  emitKeypressEvents(stdin);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.on("keypress", (_: string, key: Key = {}) => {
    if (key.sequence === "`" && !ui.handOver) {
      // shortcut for /shuffle, leaving the input as it is
      if (handledEvent(state(), "shuffle")) {
        submit("/shuffle");
        draw();
      }
      return;
    }
    const pageSize = Math.max(1, (stdout.rows || 24) - 5);
    const result = handleKey(ui, key, history, pageSize, maxScroll);
    ui = result.ui;
    if (result.quit) {
      quit();
    }
    if (result.submit != null) {
      submit(result.submit);
    }
    draw();
  });
  if (initial.endsAt != null) {
    // keep the countdown ticking
    setInterval(draw, 1000).unref();
  }
  stdout.on("resize", () => {
    stdout.write("\x1b[2J");
    draw();
  });
  draw();
}
