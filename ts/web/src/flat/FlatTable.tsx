import { BONUS_LABEL, splitTone, toneClass, toneOf } from "../ui/palette";
import { Skin } from "../ui/skins";
import {
  CSSProperties,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { columnLabel, shape, Tile, TileSet } from "@motli/core";
import { sound } from "../audio/sound";
import {
  gridLayout,
  isGridRack,
  rackTiles,
  isVolumeBoard,
} from "../game/layout";
import { canLift, letterOf } from "../game/model";
import { DragSource, DropTarget, Game } from "../game/useGame";
import { dragging, pickVolume, VolumeView } from "../ui/volumeRegistry";
import { say } from "../text";

// three.js is only loaded when a board is shown as a volume
const VolumeCanvas = lazy(() => import("../three/VolumeCanvas"));

type Press = {
  source: DragSource;
  x0: number;
  y0: number;
  dragging: boolean;
  tile: Tile;
};

/** Where the pointer is over: a board cell, the rack, or nothing */
function hitTest(x: number, y: number): DropTarget {
  const volume = pickVolume(x, y);
  if (volume) {
    return { kind: "cell", ...volume };
  }
  const el = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-cell],[data-rack]");
  if (el?.dataset.cell != null) {
    return {
      kind: "cell",
      board: el.dataset.board!,
      cell: Number(el.dataset.cell),
    };
  }
  return el?.dataset.rack != null ? { kind: "rack" } : null;
}

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** The table drawn with HTML and CSS, for the minimal and midnight themes */
export function FlatTable({
  game,
  view,
  skin,
}: {
  game: Game;
  view: VolumeView;
  skin: Skin;
}) {
  const { state, table, mode, pending, highlight } = game;
  const [ref, size] = useSize();
  const press = useRef<Press>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; tile: Tile }>();
  const [selected, setSelected] = useState<DragSource>();
  const [settled, setSettled] = useState<string>();
  const lifting = canLift(state);
  const swiping = state.info?.ui.trace != null;
  const selecting = useRef(false);
  // wordsnake: pressing a tile and dragging across others spells with them
  const swipeHeld = useRef(false);

  useEffect(() => setSelected(undefined), [state]);

  const finishDrop = useCallback(
    (source: DragSource, target: DropTarget) => {
      const ok = game.drop(source, target);
      sound.play(ok ? (target?.kind === "rack" ? "slide" : "place") : "slide");
      if (ok && target?.kind === "cell") {
        setSettled(`${target.board}:${target.cell}`);
      }
      return ok;
    },
    [game],
  );

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (p) {
        if (!p.dragging && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 5) {
          p.dragging = true;
          dragging.active = true;
          setSelected(undefined);
          sound.play("pick");
        }
        if (p.dragging) {
          setGhost({ x: e.clientX, y: e.clientY, tile: p.tile });
        }
        return;
      }
      if (selecting.current) {
        const target = hitTest(e.clientX, e.clientY);
        if (target?.kind === "cell") {
          game.select(target.board, target.cell, "move");
        }
        return;
      }
      if (swipeHeld.current) {
        const el = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest<HTMLElement>("[data-swipe]");
        if (el) {
          // only count the pointer as over a tile near its middle, so diagonals work
          const r = el.getBoundingClientRect();
          const near =
            Math.hypot(
              e.clientX - (r.left + r.width / 2),
              e.clientY - (r.top + r.height / 2),
            ) <
            r.width * 0.42;
          if (near) {
            game.swipe(el.dataset.set!, Number(el.dataset.index));
          }
        }
      }
    };
    const up = (e: PointerEvent) => {
      swipeHeld.current = false;
      const p = press.current;
      press.current = null;
      if (selecting.current) {
        selecting.current = false;
        const target = hitTest(e.clientX, e.clientY);
        if (target?.kind === "cell") {
          game.select(target.board, target.cell, "end");
        }
      }
      if (!p) return;
      dragging.active = false;
      setGhost(undefined);
      if (p.dragging) {
        finishDrop(p.source, hitTest(e.clientX, e.clientY));
        return;
      }
      // a click: racks tiles are picked up to place with another click, pending ones go back
      if (p.source.kind === "rack") {
        const same =
          selected?.kind === "rack" &&
          selected.set === p.source.set &&
          selected.index === p.source.index;
        setSelected(same ? undefined : p.source);
        sound.play(same ? "slide" : "pick");
      } else if (p.source.kind === "pending") {
        finishDrop(p.source, { kind: "rack" });
      }
    };
    // the browser took the touch over (a second finger, to zoom): nothing was meant
    const cancel = () => {
      swipeHeld.current = false;
      selecting.current = false;
      if (press.current) {
        press.current = null;
        dragging.active = false;
        setGhost(undefined);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [game, finishDrop, selected]);

  const startPress = (
    e: {
      button: number;
      clientX: number;
      clientY: number;
      preventDefault?: () => void;
    },
    source: DragSource,
    tile: Tile,
  ) => {
    if (e.button !== 0 || game.handOver) return;
    e.preventDefault?.();
    press.current = {
      source,
      x0: e.clientX,
      y0: e.clientY,
      dragging: false,
      tile,
    };
  };

  const pendingAt = new Map(pending.map((p) => [`${p.board}:${p.cell}`, p]));
  const pendingFrom = (set: string) =>
    new Set(pending.filter((p) => p.rack === set).map((p) => p.index));

  // cells sized to fit the table area (racks have a gap between tiles, in styles.css)
  const RACK_GAP = 6;
  const asVolume = (b: TileSet) => view.mode === "3d" && isVolumeBoard(b);
  const boardLayouts = table.boards.map((b) =>
    gridLayout(
      b,
      pending.filter((p) => p.board === b.name).map((p) => p.cell),
    ),
  );
  const flatLayouts = boardLayouts.filter((_, i) => !asVolume(table.boards[i]));
  // marks beside a board (wordguess's counts of right letters), a little apart from it
  const besideCols = (b: TileSet) => {
    const marks = table.beside.get(b.name);
    return marks ? gridLayout(marks).cols + 0.25 : 0;
  };
  const maxCols = Math.max(
    1,
    ...boardLayouts.flatMap((l, i) =>
      asVolume(table.boards[i]) ? [] : [l.cols + besideCols(table.boards[i])],
    ),
  );
  const totalRows = flatLayouts.reduce((n, l) => n + l.rows, 0);
  // grid racks (wordsnake's tray) are laid out like boards, a cube as slices side by side
  const rackLayout = (r: TileSet) =>
    isGridRack(r) ? gridLayout(r) : undefined;
  const rackRows = table.racks.reduce(
    (n, r) => n + (rackLayout(r)?.rows ?? 1),
    0,
  );
  // several boards (wordguess with several words) can sit side by side, in as many
  // columns as gives the biggest cells; one column stacks them, as for a single board
  const BOARD_GAP = 22;
  const maxRows = Math.max(1, ...flatLayouts.map((l) => l.rows));
  const fit = (columns: number) => {
    const stacked = Math.ceil(flatLayouts.length / columns);
    return Math.min(
      56,
      (size.w - 56 - (columns - 1) * BOARD_GAP) / (columns * maxCols),
      // the padding, the coordinates row, and the gap down to the racks; less the gaps
      // between the cells, so it all fits when the height is tight (beside a touch keyboard)
      (size.h -
        40 -
        (table.racks.length ? 16 + BOARD_GAP : 0) -
        rackRows * 64 -
        (stacked - 1) * BOARD_GAP) /
        (columns === 1 ? Math.max(1, totalRows) : stacked * maxRows) -
        2,
    );
  };
  const boardColumns = Array.from(
    { length: Math.max(1, flatLayouts.length) },
    (_, i) => i + 1,
  ).reduce((best, c) => (fit(c) > fit(best) ? c : best), 1);
  // small enough to fit beside a touch keyboard; two fingers zoom in on it
  const boardCell = Math.floor(Math.max(10, fit(boardColumns)));
  const maxRackCols = Math.max(
    1,
    ...table.racks.map((r) => rackLayout(r)?.cols ?? 1),
  );
  const rackCell = Math.floor(
    table.boards.length
      ? Math.min(54, (size.w - 32) / Math.max(maxRackCols, 7) - RACK_GAP)
      : Math.min(
          92,
          (size.w - 32) / maxRackCols - RACK_GAP,
          (size.h - 60) / Math.max(1, rackRows) - RACK_GAP,
        ),
  );

  const tileFace = (tile: Tile, opts: { score?: boolean } = {}) => (
    <>
      <span className="letter">{tile.values[0]?.toUpperCase()}</span>
      {opts.score !== false && tile.score > 0 && (
        <span className="points">{tile.score}</span>
      )}
    </>
  );

  /** Marks beside a board's rows: blank tiles, as many as a guess's letters are right */
  const marksBeside = (marks: TileSet) => {
    const layout = gridLayout(marks);
    return (
      <div
        className="board"
        aria-label={marks.name}
        style={
          {
            "--cell": `${boardCell}px`,
            gridTemplateColumns: `repeat(${layout.cols}, var(--cell))`,
            gridTemplateRows: `repeat(${layout.rows}, var(--cell))`,
          } as CSSProperties
        }
      >
        {layout.cells.map(({ index, x, y }) => {
          const tone = toneClass(marks.tiles[index].colors);
          return (
            <div
              key={index}
              className="cell"
              style={{ gridColumn: x + 1, gridRow: y + 1 }}
            >
              {tone && <div className={`tile ${tone}`} />}
            </div>
          );
        })}
      </div>
    );
  };

  const board = (set: TileSet, i: number) => {
    if (asVolume(set)) {
      return (
        <section key={set.name} className="volume-wrap">
          <Suspense
            fallback={<div className="splash">{say("view.building")}</div>}
          >
            <VolumeCanvas
              board={set}
              game={game}
              skin={skin}
              view={view}
              selected={selected}
              onCellClick={(cell) => {
                if (selected) {
                  finishDrop(selected, { kind: "cell", board: set.name, cell });
                  setSelected(undefined);
                }
              }}
              onTilePress={(source, tile, e) => startPress(e, source, tile)}
            />
          </Suspense>
        </section>
      );
    }
    const layout = boardLayouts[i];
    const marks = table.beside.get(set.name);
    const traced = {
      has: (index: number) => highlight.has(`${set.name}:${index}`),
    };
    // row numbers and column letters, for typing positions like "8h"
    const coords = set.display?.coordinates && shape(set).length === 2;
    const o = coords ? 1 : 0;
    const colsShown = [
      ...new Map(layout.cells.map((c) => [c.x, c.index % set.width])).entries(),
    ];
    const rowsShown = [
      ...new Map(
        layout.cells.map((c) => [c.y, Math.floor(c.index / set.width)]),
      ).entries(),
    ];
    return (
      <section
        key={set.name}
        className={`board-wrap ${marks ? "with-marks" : ""}`}
      >
        <div
          className={`board ${set.display?.boxed ? "boxed" : ""}`}
          style={
            {
              "--cell": `${boardCell}px`,
              gridTemplateColumns: `${coords ? "auto " : ""}repeat(${layout.cols}, var(--cell))`,
              gridTemplateRows: `${coords ? "auto " : ""}repeat(${layout.rows}, var(--cell))`,
            } as CSSProperties
          }
        >
          {coords &&
            colsShown.map(([x, col]) => (
              <span
                key={`c${x}`}
                className="coord"
                style={{ gridColumn: x + 2, gridRow: 1 }}
              >
                {columnLabel(col)}
              </span>
            ))}
          {coords &&
            rowsShown.map(([y, row]) => (
              <span
                key={`r${y}`}
                className="coord"
                style={{ gridColumn: 1, gridRow: y + 2 }}
              >
                {row + 1}
              </span>
            ))}
          {layout.cells.map(({ index, x, y }) => {
            const tile = set.tiles[index];
            const key = `${set.name}:${index}`;
            const p = pendingAt.get(key);
            const rack = p && state.tileSets.find((r) => r.name === p.rack);
            const pendingTile = p && rack?.tiles[p.index];
            const tone = tile.empty ? toneOf(tile.colors) : undefined;
            const isSelecting = mode === "select";
            return (
              <div
                key={index}
                className={`cell ${tile.empty ? toneClass(tile.colors) : ""} ${traced?.has(index) ? "traced" : ""}`}
                style={{ gridColumn: x + 1 + o, gridRow: y + 1 + o }}
                data-board={set.name}
                data-cell={index}
                onPointerDown={(e) => {
                  if (isSelecting && !tile.empty) {
                    e.preventDefault();
                    selecting.current = true;
                    game.select(set.name, index, "start");
                  }
                }}
                onClick={() => {
                  if (selected && tile.empty && !p) {
                    finishDrop(selected, {
                      kind: "cell",
                      board: set.name,
                      cell: index,
                    });
                    setSelected(undefined);
                  }
                }}
              >
                {pendingTile ? (
                  <div
                    className={`tile pending ${settled === key ? "settle" : ""}`}
                    onPointerDown={(e) =>
                      startPress(
                        e,
                        { kind: "pending", board: set.name, cell: index },
                        pendingTile,
                      )
                    }
                    onAnimationEnd={() => setSettled(undefined)}
                    style={
                      press.current?.source.kind === "pending" &&
                      ghost &&
                      press.current.source.cell === index &&
                      press.current.source.board === set.name
                        ? { opacity: 0.25 }
                        : undefined
                    }
                  >
                    {tileFace(pendingTile)}
                  </div>
                ) : !tile.empty ? (
                  <div
                    className={`tile ${toneClass(tile.colors)} ${lifting ? "liftable" : ""} ${settled === key ? "settle" : ""}`}
                    onAnimationEnd={() => setSettled(undefined)}
                    onPointerDown={
                      lifting
                        ? (e) =>
                            startPress(
                              e,
                              { kind: "placed", board: set.name, cell: index },
                              tile,
                            )
                        : undefined
                    }
                  >
                    {tileFace(tile, { score: state.info?.ui.tileScores })}
                  </div>
                ) : tone && BONUS_LABEL[tone] ? (
                  <span className="cell-label">{BONUS_LABEL[tone]}</span>
                ) : null}
              </div>
            );
          })}
        </div>
        {marks && marksBeside(marks)}
      </section>
    );
  };

  const rack = (set: TileSet) => {
    const layout = rackLayout(set);
    const grid = layout != null;
    const hidden = pendingFrom(set.name);
    const traced = {
      has: (index: number) => highlight.has(`${set.name}:${index}`),
    };
    const draggable = mode === "place";
    const tileEl = (tile: Tile, index: number, style?: CSSProperties) => {
      const isSelected =
        selected?.kind === "rack" &&
        selected.set === set.name &&
        selected.index === index;
      if (tile.empty) {
        return <span key={index} className="spacer" style={style} />;
      }
      if (grid && hidden.has(index)) {
        return <span key={index} className="spacer" style={style} />;
      }
      const dragged =
        ghost &&
        press.current?.source.kind === "rack" &&
        press.current.source.set === set.name &&
        press.current.source.index === index;
      return (
        <button
          key={tile.id}
          type="button"
          className={`tile ${toneClass(tile.colors)} ${isSelected ? "selected" : ""} ${traced?.has(index) ? "traced" : ""} ${dragged ? "dragging" : ""}`}
          style={{ ...style, ...splitTone(tile.colors) }}
          data-swipe={swiping ? "" : undefined}
          data-set={set.name}
          data-index={index}
          onPointerDown={(e) => {
            if (draggable) {
              startPress(e, { kind: "rack", set: set.name, index }, tile);
            } else if (swiping) {
              e.preventDefault();
              (e.target as HTMLElement).releasePointerCapture?.(e.pointerId);
              swipeHeld.current = true;
              game.tap(set.name, index);
            }
          }}
          onClick={() => {
            if (!draggable && !swiping) {
              game.tap(set.name, index);
            }
          }}
          aria-label={tile.values[0]}
        >
          {tileFace(tile, {
            score: state.info?.ui.tileScores,
          })}
        </button>
      );
    };
    return (
      <section
        key={set.name}
        className={`rack ${grid ? "grid-rack" : ""} ${set.display?.boxed && !grid ? "boxed" : ""}`}
        data-rack=""
        style={
          {
            "--cell": `${rackCell}px`,
            ...(layout
              ? { gridTemplateColumns: `repeat(${layout.cols}, var(--cell))` }
              : {}),
          } as CSSProperties
        }
      >
        {layout
          ? layout.cells.map(({ index, x, y }) =>
              tileEl(set.tiles[index], index, {
                gridColumn: x + 1,
                gridRow: y + 1,
              }),
            )
          : rackTiles(set, hidden).map(({ tile, index }) =>
              tileEl(tile, index),
            )}
        {!grid && rackTiles(set, hidden).length === 0 && (
          <span className="rack-empty">
            {set.display?.title ?? set.name} is empty
          </span>
        )}
      </section>
    );
  };

  const playerName = (owner?: number) =>
    owner == null
      ? ""
      : (state.players?.[owner]?.name ??
        say("table.player", { number: owner + 1 }));

  return (
    <div className={`flat-table mode-${mode}`} ref={ref}>
      {boardColumns > 1 ? (
        <div
          className="boards"
          style={{ gridTemplateColumns: `repeat(${boardColumns}, auto)` }}
        >
          {table.boards.map(board)}
        </div>
      ) : (
        table.boards.map(board)
      )}
      {table.words.length > 0 && (
        <section className="words">
          {table.words.map(({ owner, sets }) => (
            <div key={owner ?? "words"} className="word-group">
              {owner != null && <h3>{playerName(owner)}</h3>}
              {sets.map((set) => (
                <div
                  key={set.name}
                  className="word"
                  style={{ "--cell": "34px" } as CSSProperties}
                >
                  {set.tiles.map((tile, i) => (
                    <button
                      key={tile.id}
                      type="button"
                      className={`tile small ${highlight.has(`${set.name}:${i}`) ? "traced" : ""}`}
                      onClick={() => game.tap(set.name, i)}
                      aria-label={letterOf(set, i)}
                    >
                      {letterOf(set, i).toUpperCase()}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </section>
      )}
      {table.racks.map(rack)}
      {ghost && (
        <div
          className="tile ghost"
          style={
            {
              "--cell": `${table.boards.length ? Math.max(boardCell, 40) : rackCell}px`,
              left: ghost.x,
              top: ghost.y,
            } as CSSProperties
          }
        >
          {tileFace(ghost.tile)}
        </div>
      )}
    </div>
  );
}
