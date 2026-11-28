import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChatEvent,
  handledEvent,
  Label,
  NetSession,
  parseChat,
  parseInput,
  PlayEvent,
  Repl,
  scoreOf,
  State,
  TileSet,
} from "@motli/core";
import { t } from "@motli/core";
import { say } from "../text";
import { sound } from "../audio/sound";
import {
  canLift,
  formatCell,
  liftCommand,
  lineBetween,
  Mode,
  modeOf,
  Pending,
  placementCommand,
  tableau,
  Tableau,
  tapSelection,
} from "./model";
import {
  backspace as backspaceSegments,
  inputOf,
  isUsed,
  refKey,
  removeSegment,
  Segment,
  tapTile,
  TileRef,
  typeText,
} from "./spelling";

/** Every cell of the word search word selected, not just its ends */
function selectionLine(s: State, selection: TileRef[]): TileRef[] {
  const [start, end] = selection;
  const board = start && s.tileSets.find((b) => b.name === start.set);
  const line =
    board && end && end.set === start.set
      ? lineBetween(board, start.index, end.index)
      : undefined;
  return line ? line.map((index) => ({ set: start.set, index })) : selection;
}

export type LogEntry = {
  id: number;
  kind: "input" | "message" | "error" | "chat";
  text: string;
};

/** Where a dragged tile came from */
export type DragSource =
  | { kind: "rack"; set: string; index: number }
  | { kind: "pending"; board: string; cell: number }
  | { kind: "placed"; board: string; cell: number };

/** Where it was dropped */
export type DropTarget =
  | { kind: "cell"; board: string; cell: number }
  | { kind: "rack" }
  | null;

/** Everything a renderer (flat or 3D) needs to show the table and act on it */
export type Game = {
  state: State;
  table: Tableau;
  mode: Mode;
  /** The player at the screen, whose private tiles are shown */
  viewer?: number;
  input: string;
  /** The input as tiles: each letter typed or tile tapped, and the tile it uses */
  segments: Segment[];
  pending: Pending[];
  /**
   * Tiles to mark: those in the word being spelled (in games where each tile can only be
   * used once), or the ends of a word search selection. Keyed by refKey
   */
  highlight: Set<string>;
  log: LogEntry[];
  showHelp: boolean;
  /** Set while hot seat play waits for the next player to take the screen */
  handOver?: string;
  /** In online games, who the game is waiting for, when it isn't this player's turn */
  waitingFor?: string;
  /** Whether the game is played online, with each player at their own screen */
  online: boolean;
  /**
   * Whether this screen only shows the board, while every player plays from their own: it
   * shows only what's public, and takes no input (bar Play again, once it's over)
   */
  watching: boolean;
  /** Seconds left, in timed games */
  timeLeft?: number;
  /** The latest scoring play, for a points popup */
  lastScore?: { id: number; points: number };

  type: (text: string) => void;
  backspace: () => void;
  clearInput: () => void;
  history: (direction: -1 | 1) => void;
  /** Enter: submits the typed input, or else plays the pending tiles */
  submit: () => void;
  choose: (index: number) => void;
  command: (line: string) => void;
  /** Moves a tile; returns whether it went where it was dropped */
  drop: (source: DragSource, target: DropTarget) => boolean;
  /**
   * Tapping a tile adds it to the word; tapping it again takes it out, if each tile can
   * only be used once
   */
  tap: (set: string, index: number) => void;
  /** Swiping onto another tile while pressed (wordsnake) adds it, if it isn't already used */
  swipe: (set: string, index: number) => void;
  /** Takes a letter (or tile) out of the word being spelled */
  removeSegment: (at: number) => void;
  /**
   * Word search: pressing on a word's first letter, dragging over the board and releasing
   * on its last, or tapping its letters one at a time
   */
  select: (
    board: string,
    cell: number,
    phase: "start" | "move" | "end",
  ) => void;
  recall: () => void;
  reveal: () => void;
  toggleHelp: () => void;
  canShuffle: boolean;
  /** Plays the game again, once it's over: the same settings and players */
  replay: () => void;
};

const MAX_LOG = 200;
let nextId = 1;

/**
 * Runs one game: the Repl from core, or for online games the session (which sends plays
 * to the other players and applies theirs), plus what's typed, dragged and pending
 */
export function useGame(
  initial: State,
  onNewGame: () => void,
  /** Starts this game afresh, for /replay (online, the session does it) */
  onReplay: () => void,
  session?: NetSession,
): Game {
  const repl = useMemo(() => session ?? new Repl(initial), [session, initial]);
  /** The game as it stands; a session's game exists once it has started */
  const current = useCallback(() => repl.state ?? initial, [repl, initial]);
  const [state, setStateValue] = useState(initial);
  // the game last shown, to tell what each play changed
  const shown = useRef(initial);
  const setState = useCallback((s: State) => {
    shown.current = s;
    setStateValue(s);
  }, []);
  /** The game's clock: online, time since the host started the game */
  const clock = useCallback(
    () => (session ? session.elapsed() : Date.now()),
    [session],
  );
  const [segments, setSegmentsState] = useState<Segment[]>([]);
  // kept in a ref too, so quick taps and swipes always build on the latest
  const segmentsRef = useRef(segments);
  const setSegments = useCallback((next: Segment[]) => {
    segmentsRef.current = next;
    setSegmentsState(next);
  }, []);
  const setInput = useCallback(
    (text: string) => setSegments(text.split("").map((ch) => ({ text: ch }))),
    [setSegments],
  );
  const input = inputOf(segments);
  const [pending, setPending] = useState<Pending[]>([]);
  // word search: the cells at the ends of the word being selected
  const [selection, setSelection] = useState<TileRef[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [showHelp, setShowHelp] = useState(false);
  const [handOver, setHandOver] = useState<string>();
  const [lastScore, setLastScore] = useState<Game["lastScore"]>();
  const [now, setNow] = useState(() =>
    session ? session.elapsed() : Date.now(),
  );
  const past = useRef<{ lines: string[]; index: number }>({
    lines: [],
    index: 0,
  });
  // word search: the cell pressed, and the selection from before it was pressed
  const selectStart = useRef<{
    cell: number;
    before: number[];
    dragged: boolean;
    /** While dragged, the ends of the word shown */
    ends: number[];
  }>(undefined);

  // a new game starts fresh
  useEffect(() => {
    setState(session?.state ?? initial);
    setSegments([]);
    setPending([]);
    setSelection([]);
    setLog([{ id: nextId++, kind: "message", text: say("log.howToPlay") }]);
    setHandOver(undefined);
    setShowHelp(false);
  }, [initial, session, setSegments, setState]);

  const mode = modeOf(state);
  const watching = session?.watching ?? false;
  const viewer = session
    ? session.me
    : state.players
      ? handOver
        ? -1
        : (state.turn ?? 0)
      : undefined;
  const table = useMemo(() => tableau(state, viewer), [state, viewer]);
  /** The tiles words are spelled from: racks and pools, then players' words (anagrams) */
  const sources = useMemo(
    () => [...table.racks, ...table.words.flatMap((w) => w.sets)],
    [table],
  );

  const addLog = useCallback((...entries: Omit<LogEntry, "id">[]) => {
    setLog((l) =>
      [...l, ...entries.map((e) => ({ ...e, id: nextId++ }))].slice(-MAX_LOG),
    );
  }, []);

  useEffect(() => {
    const onUnhandled = ([command]: [string, string[]]) => {
      switch (command) {
        case "h":
        case "help":
          setShowHelp((v) => !v);
          return;
        case "new":
          onNewGame();
          return;
        case "replay":
          if (repl.state?.over) {
            onReplay();
          } else {
            addLog({ kind: "error", text: t("invalid.notOver") });
            sound.play("error");
          }
          return;
        default:
          addLog({
            kind: "error",
            text: say("log.unknownCommand", { command }),
          });
          sound.play("error");
      }
    };
    return repl instanceof NetSession
      ? repl.addTypedListener("unhandledCommand", onUnhandled)
      : repl.addTypedListener("unhandledCommand", onUnhandled);
  }, [repl, addLog, onNewGame, onReplay]);

  /**
   * Shows what a play changed: its messages, sounds and points. Returns whether it was
   * played, rather than rejected or answered with choices
   */
  const show = useCallback(
    (
      s: State,
      before: State,
      actor: number | undefined,
      line: string,
      count = 0,
      mine = true,
    ): boolean => {
      if (s === before) {
        return false;
      }
      const labels = (ls?: Label[]) => (ls ?? []).map((l) => t(l));
      addLog(
        ...[...labels(s.messages), ...labels(s.announcements)].map((text) => ({
          kind: "message" as const,
          text,
        })),
        ...s.invalidities.map(({ label }) => ({
          kind: "error" as const,
          text: t(label),
        })),
      );
      setState(s);
      if (s.invalidities.length > 0) {
        sound.play("error");
        return false;
      }
      if ((s.choices?.length ?? 0) > 0) {
        sound.play("choice");
        return false;
      }
      const points = scoreOf(s, actor).value - scoreOf(before, actor).value;
      const [cmd] = line.trim().split(/\s+/);
      if (cmd === "/shuffle") {
        sound.play("shuffle");
      } else {
        sound.play("play", {
          count: count || line.split(" ")[0].length,
          points,
        });
      }
      if (points > 0) {
        setLastScore({ id: nextId++, points });
      }
      if (s.over && !before.over) {
        setTimeout(() => sound.play("over"), 450);
      }
      if (s.players && s.turn !== actor && !s.over && !s.simultaneous) {
        if (session) {
          // each player has their own screen: just a nudge when it's their turn
          if (s.turn === session.me && !mine) {
            setTimeout(() => sound.play("turn"), 350);
          }
        } else {
          setTimeout(() => sound.play("turn"), 350);
          if (s.tileSets.some((set) => set.display?.private)) {
            setHandOver(s.players[s.turn ?? 0].name);
            setPending([]);
          }
        }
      }
      return true;
    },
    [addLog, session, setState],
  );

  /**
   * Runs a line of input through the game, reporting the results. Online, a play that
   * will succeed is sent to the other players, and shown once it comes back (see below)
   */
  const run = useCallback(
    (line: string, count = 0): boolean => {
      const before = current();
      addLog({
        kind: "input",
        text: say("log.typed", { line: line || say("log.typedNothing") }),
      });
      repl.handleInput(line);
      const s = current();
      if (session && s === before) {
        // sent, unless it wasn't a game command (e.g. /help) or was a chat message
        return (
          parseChat(line) == null && handledEvent(before, parseInput(line)[0])
        );
      }
      return show(s, before, before.turn, line, count);
    },
    [repl, current, session, addLog, show],
  );

  // online, every play (this player's too) is applied when the host sends it back
  useEffect(() => {
    if (!session) {
      return;
    }
    const error = (text: string) => {
      addLog({ kind: "error", text });
      sound.play("error");
    };
    const sync = () => {
      if (session.state) {
        setState(session.state);
      }
    };
    const onPlay = ({ player, input, mine }: PlayEvent) => {
      const s = session.state;
      if (!s) {
        return;
      }
      if (!mine && s.simultaneous) {
        // others' plays are private (e.g. the words they find): only show what's
        // announced to everyone
        addLog(
          ...(s.announcements ?? []).map((a) => ({
            kind: "message" as const,
            text: t(a),
          })),
        );
        sync();
        return;
      }
      if (!mine) {
        const name = s.players?.[player]?.name ?? "";
        addLog({
          kind: "message",
          text: say("log.played", {
            name,
            input: input || say("log.passed"),
          }),
        });
      }
      show(s, shown.current, player, input, 0, mine);
    };
    const onLeft = ({ name }: { name: string }) => {
      error(say("log.left", { name }));
      sync();
    };
    const onClosed = () => error(t("invalid.disconnected"));
    const onChat = ({ from, text, to, mine }: ChatEvent) => {
      addLog({
        kind: "chat",
        text:
          to == null
            ? say("log.chat", { name: from, text })
            : mine
              ? say("log.chatTo", { name: to, text })
              : say("log.chatFrom", { name: from, text }),
      });
      if (!mine) {
        sound.play("pick");
      }
    };
    const stop = [
      session.addTypedListener("chat", onChat),
      session.addTypedListener("play", onPlay),
      session.addTypedListener("left", onLeft),
      session.addTypedListener("error", error),
      session.addTypedListener("closed", onClosed),
    ];
    // in case anything was played before this was listening
    sync();
    return () => stop.forEach((f) => f());
  }, [session, addLog, show, setState]);

  // pending tiles follow their tile if the rack changes (e.g. a shuffle or a lift), and
  // drop out if it's gone or its cell was filled
  useEffect(() => {
    setPending((ps) => {
      let changed = false;
      const next = ps.flatMap((p) => {
        const rack = state.tileSets.find((set) => set.name === p.rack);
        const board = state.tileSets.find((set) => set.name === p.board);
        const index = p.tile
          ? (rack?.tiles.findIndex((tile) => tile.id === p.tile) ?? -1)
          : p.index;
        if (
          rack == null ||
          board == null ||
          !board.tiles[p.cell]?.empty ||
          index < 0 ||
          rack.tiles[index].empty
        ) {
          changed = true;
          return [];
        }
        if (index !== p.index) {
          changed = true;
        }
        return [{ ...p, index }];
      });
      return changed ? next : ps;
    });
  }, [state]);

  const remember = (line: string) => {
    if (line) {
      past.current.lines.push(line);
    }
    past.current.index = past.current.lines.length;
  };

  const submit = useCallback(() => {
    if (handOver) {
      return;
    }
    const line = input.trim();
    setSegments([]);
    setSelection([]);
    if (line) {
      remember(line);
      run(line);
      return;
    }
    if (pending.length > 0) {
      const result = placementCommand(current(), pending);
      if ("error" in result) {
        addLog({ kind: "error", text: result.error });
        sound.play("error");
        return;
      }
      if (run(result.input, pending.length)) {
        setPending([]);
      }
      return;
    }
    // an empty line means something in some games (flipping or passing, in anagrams)
    if (state.info?.ui.emptyEnter) {
      run("");
    }
  }, [handOver, input, pending, current, run, addLog, state, setSegments]);

  const command = useCallback(
    (line: string) => {
      remember(line);
      run(line);
    },
    [run],
  );

  // timed games end when time is up, even without input
  const endsAt = state.endsAt;
  useEffect(() => {
    if (endsAt == null || state.over) {
      return;
    }
    const timer = setInterval(() => {
      setNow(clock());
      // online, the session ends the game for everyone
      if (!session && clock() >= endsAt && !current().over) {
        run("");
      }
    }, 250);
    return () => clearInterval(timer);
  }, [endsAt, state.over, current, run, clock, session]);
  const timeLeft =
    endsAt != null && !state.over
      ? Math.max(0, Math.ceil((endsAt - now) / 1000))
      : undefined;

  const type = useCallback(
    (text: string) => {
      setSegments(typeText(current(), sources, segmentsRef.current, text));
      sound.play("key");
    },
    [repl, sources, setSegments],
  );

  const drop = useCallback(
    (source: DragSource, target: DropTarget): boolean => {
      const s = current();
      const occupied = (board: string, cell: number) =>
        pending.some((p) => p.board === board && p.cell === cell) ||
        !s.tileSets.find((set) => set.name === board)?.tiles[cell]?.empty;

      if (source.kind === "rack") {
        if (target?.kind !== "cell" || occupied(target.board, target.cell)) {
          return false;
        }
        const tile = s.tileSets.find((set) => set.name === source.set)?.tiles[
          source.index
        ];
        setPending((ps) => [
          ...ps,
          {
            board: target.board,
            cell: target.cell,
            rack: source.set,
            index: source.index,
            tile: tile?.id,
          },
        ]);
        return true;
      }
      if (source.kind === "pending") {
        if (target?.kind === "rack") {
          setPending((ps) =>
            ps.filter(
              (p) => !(p.board === source.board && p.cell === source.cell),
            ),
          );
          return true;
        }
        if (target?.kind !== "cell" || occupied(target.board, target.cell)) {
          return false;
        }
        setPending((ps) =>
          ps.map((p) =>
            p.board === source.board && p.cell === source.cell
              ? { ...p, board: target.board, cell: target.cell }
              : p,
          ),
        );
        return true;
      }
      // a tile already played: only games that allow taking tiles back (wordrush)
      const board = s.tileSets.find((set) => set.name === source.board);
      if (!canLift(s) || board == null) {
        return false;
      }
      if (target?.kind === "cell" && occupied(target.board, target.cell)) {
        return false;
      }
      if (target?.kind !== "cell" && target?.kind !== "rack") {
        return false;
      }
      const letter = board.tiles[source.cell].values[0];
      if (!run(liftCommand(board, source.cell), 1)) {
        return false;
      }
      if (target.kind === "cell") {
        // the lifted tile is back in the hand: place it where it was dropped
        const after = current();
        const rack = table.racks[0]?.name;
        const hand = after.tileSets.find((set) => set.name === rack);
        const taken = new Set(
          pending.filter((p) => p.rack === rack).map((p) => p.index),
        );
        const index =
          hand?.tiles.findIndex(
            (tile, i) =>
              !tile.empty && tile.values[0] === letter && !taken.has(i),
          ) ?? -1;
        if (rack && hand && index >= 0) {
          setPending((ps) => [
            ...ps,
            {
              board: target.board,
              cell: target.cell,
              rack,
              index,
              tile: hand.tiles[index].id,
            },
          ]);
        }
      }
      return true;
    },
    [repl, pending, run, table],
  );

  const tap = useCallback(
    (set: string, index: number) => {
      const before = segmentsRef.current;
      const after = tapTile(current(), before, { set, index });
      if (after !== before) {
        setSegments(after);
        sound.play(after.length < before.length ? "unkey" : "key");
      }
    },
    [repl, setSegments],
  );

  const swipe = useCallback(
    (set: string, index: number) => {
      const before = segmentsRef.current;
      if (isUsed(before, { set, index })) {
        return;
      }
      const after = tapTile(current(), before, { set, index });
      if (after !== before) {
        setSegments(after);
        sound.play("key");
      }
    },
    [repl, setSegments],
  );

  /**
   * Word search: plays the selection right away if it's one of the words still to find,
   * read either way. Whether it did
   */
  const enterFound = useCallback(
    (board: TileSet, ends: number[]) => {
      const s = current();
      const list = s.tileSets.find((t) => t.name === s.info?.ui.findList);
      const [start, end] = ends;
      const line = list && end != null && lineBetween(board, start, end);
      if (!line || handOver) {
        return false;
      }
      const word = line.map((i) => board.tiles[i].values[0] ?? "").join("");
      const backwards = [...line]
        .reverse()
        .map((i) => board.tiles[i].values[0] ?? "")
        .join("");
      const found = list.tiles.some(
        (t) =>
          t.colors.length === 0 &&
          (t.values[0] === word || t.values[0] === backwards),
      );
      if (!found) {
        return false;
      }
      const command = ends.map((c) => formatCell(board, c)).join(" ");
      setSegments([]);
      setSelection([]);
      remember(command);
      run(command);
      return true;
    },
    [repl, handOver, run, setSegments],
  );

  const select = useCallback(
    (boardName: string, cell: number, phase: "start" | "move" | "end") => {
      const board = current().tileSets.find((s) => s.name === boardName);
      if (!board) {
        return;
      }
      const show = (cells: number[]) => {
        setInput(cells.map((c) => formatCell(board, c)).join(" "));
        setSelection(cells.map((index) => ({ set: boardName, index })));
      };
      if (phase === "start") {
        // nothing changes yet: a tap adds to the word, a drag starts a new one
        const before = selection
          .filter((ref) => ref.set === boardName)
          .map((ref) => ref.index);
        selectStart.current = { cell, before, dragged: false, ends: [] };
        return;
      }
      const press = selectStart.current;
      if (!press) {
        return;
      }
      if (phase === "move") {
        // dragging: the word runs from where it was pressed to the pointer, when in line
        if (cell === press.cell) {
          if (press.dragged) {
            press.ends = [cell];
            show(press.ends);
          }
        } else if (lineBetween(board, press.cell, cell)) {
          if (!press.dragged) {
            sound.play("key");
          }
          press.dragged = true;
          press.ends = [press.cell, cell];
          show(press.ends);
        }
        return;
      }
      selectStart.current = undefined;
      if (press.dragged) {
        if (!enterFound(board, press.ends)) {
          sound.play("key");
        }
        return;
      }
      const next = tapSelection(board, press.before, press.cell);
      show(next);
      if (!enterFound(board, next)) {
        sound.play(next.length > press.before.length ? "key" : "unkey");
      }
    },
    [repl, setInput, selection, enterFound],
  );

  const recall = useCallback(() => {
    if (pending.length > 0) {
      sound.play("slide");
    }
    setPending([]);
  }, [pending]);

  return {
    state,
    table,
    mode,
    viewer,
    input,
    segments,
    pending,
    highlight: new Set(
      (mode === "select"
        ? selectionLine(current(), selection)
        : segments.flatMap((seg) => (seg.tile ? [seg.tile] : []))
      ).map(refKey),
    ),
    log,
    showHelp,
    handOver,
    waitingFor:
      session && !session.isMyTurn && !state.over && !state.simultaneous
        ? session.currentName
        : undefined,
    online: session != null,
    watching,
    timeLeft,
    lastScore,
    type,
    backspace: () => {
      if (input) {
        sound.play("unkey");
      }
      setSegments(backspaceSegments(segmentsRef.current));
      setSelection([]);
    },
    clearInput: () => {
      setSegments([]);
      setSelection([]);
    },
    history: (direction) => {
      const h = past.current;
      h.index = Math.max(0, Math.min(h.lines.length, h.index + direction));
      setSegments(typeText(current(), sources, [], h.lines[h.index] ?? ""));
    },
    submit,
    choose: (index) => run(`${index + 1}`),
    command,
    // a screen only showing the board can't move anything
    drop: watching ? () => false : drop,
    tap: watching ? () => {} : tap,
    swipe: watching ? () => {} : swipe,
    removeSegment: (at) => {
      setSegments(removeSegment(segmentsRef.current, at));
      sound.play("unkey");
    },
    select: watching ? () => {} : select,
    recall,
    reveal: () => setHandOver(undefined),
    toggleHelp: () => setShowHelp((v) => !v),
    canShuffle: handledEvent(state, "shuffle"),
    replay: () => command("/replay"),
  };
}
