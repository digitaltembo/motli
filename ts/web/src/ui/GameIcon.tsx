import type { ReactNode } from "react";

/**
 * Small pictures of each game, drawn from plain tiles and board cells in the theme's
 * colors. Everything sits on a 10-unit grid in a 50 by 50 box.
 */

type Fill =
  | "tile"
  | "cell"
  | "bonus-1"
  | "bonus-2"
  | "bonus-3"
  | "bonus-4"
  | "good"
  | "near"
  | "miss"
  | "down";

const FILLS: Record<Fill, string> = {
  tile: "var(--tile)",
  cell: "var(--cell-bg)",
  "bonus-1": "var(--bonus-1)",
  "bonus-2": "var(--bonus-2)",
  "bonus-3": "var(--bonus-3)",
  "bonus-4": "var(--bonus-4)",
  good: "var(--good)",
  near: "var(--near)",
  miss: "var(--miss)",
  // a face-down tile
  down: "var(--muted)",
};

/** A tile or cell at grid column x, row y (fractions allowed) */
function Sq({ x, y, fill }: { x: number; y: number; fill: Fill }) {
  const tile = fill !== "cell" && !fill.startsWith("bonus");
  return (
    <rect
      x={x * 10 + 1}
      y={y * 10 + 1}
      width={8}
      height={8}
      rx={tile ? 2 : 1}
      fill={FILLS[fill]}
      stroke={tile ? "var(--tile-edge)" : "var(--line)"}
      strokeWidth={0.75}
    />
  );
}

const cells = (
  list: [number, number][],
  fill: Fill | ((x: number, y: number) => Fill),
) =>
  list.map(([x, y]) => (
    <Sq
      key={`${x},${y}`}
      x={x}
      y={y}
      fill={typeof fill === "function" ? fill(x, y) : fill}
    />
  ));

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const square = (n: number, offset = 0) =>
  range(n).flatMap((y) =>
    range(n).map((x) => [x + offset, y + offset] as [number, number]),
  );

/** A word along a row or column, from (x, y) */
const word = (x: number, y: number, length: number, down = false) =>
  range(length).map(
    (i) => (down ? [x, y + i] : [x + i, y]) as [number, number],
  );

function gridwords() {
  const bonus: Record<string, Fill> = {
    "0,0": "bonus-4",
    "4,0": "bonus-4",
    "0,4": "bonus-4",
    "4,4": "bonus-4",
    "2,2": "bonus-3",
    "1,1": "bonus-2",
    "3,3": "bonus-2",
    "2,0": "bonus-1",
    "0,2": "bonus-1",
    "4,2": "bonus-1",
    "2,4": "bonus-1",
  };
  return (
    <>
      {cells(square(5), (x, y) => bonus[`${x},${y}`] ?? "cell")}
      {cells(
        [...word(0, 2, 4), ...word(2, 0, 5, true).filter(([, y]) => y !== 2)],
        "tile",
      )}
    </>
  );
}

function wordrush() {
  return cells(
    [
      ...word(0, 1, 5),
      ...word(1, 2, 3, true),
      [3, 0],
      [3, 2],
      ...word(2, 4, 3),
    ],
    "tile",
  );
}

function wordguess() {
  const rows: Fill[][] = [
    ["miss", "near", "miss", "miss", "good"],
    ["good", "miss", "good", "near", "good"],
  ];
  return (
    <g transform="translate(0 10)">
      {rows.map((row, y) =>
        row.map((fill, x) => <Sq key={`${x},${y}`} x={x} y={y} fill={fill} />),
      )}
      {cells(word(0, 2, 5), "cell")}
    </g>
  );
}

function wordsnake() {
  const path: [number, number][] = [
    [0, 3],
    [1, 2],
    [2, 2],
    [3, 1],
    [2, 0],
  ];
  const on = new Set(path.map(([x, y]) => `${x},${y}`));
  return (
    <g transform="translate(5 5)">
      {cells(square(4), (x, y) => (on.has(`${x},${y}`) ? "good" : "tile"))}
      <polyline
        points={path.map(([x, y]) => `${x * 10 + 5},${y * 10 + 5}`).join(" ")}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

function wordsearch() {
  return (
    <>
      {cells(square(5), "tile")}
      <rect
        x={0.5}
        y={0.5}
        width={29}
        height={9}
        rx={4.5}
        fill="none"
        stroke="var(--accent)"
        strokeWidth={1.5}
      />
      <rect
        x={-25.5}
        y={-4.5}
        width={51}
        height={9}
        rx={4.5}
        transform="translate(20 30) rotate(-45)"
        fill="none"
        stroke="var(--accent)"
        strokeWidth={1.5}
      />
    </>
  );
}

function mixwords() {
  // seven letters in a row, the first the one every word needs, shrunk to fit
  return (
    <g transform="translate(-3 21) scale(0.8)">
      <Sq x={0} y={0} fill="near" />
      {cells(word(1, 0, 6), "tile")}
    </g>
  );
}

function anagrams() {
  const pool: [number, number][] = [
    [0.2, 0.3],
    [1.4, 0],
    [2.8, 0.5],
    [4, 0.1],
    [0.7, 1.5],
    [2.1, 1.6],
    [3.5, 1.7],
  ];
  return (
    <>
      {cells(pool, "down")}
      {cells(word(0.5, 3.4, 4), "tile")}
    </>
  );
}

/** For games without a picture of their own */
function generic() {
  return <g transform="translate(0 5)">{cells(word(0.5, 1.5, 4), "tile")}</g>;
}

const ICONS: Record<string, () => ReactNode> = {
  gridwords,
  wordrush,
  wordguess,
  wordsnake,
  wordsearch,
  mixwords,
  anagrams,
};

export function GameIcon({ id }: { id: string }) {
  return (
    <svg
      className="game-icon"
      viewBox="-5 -5 60 60"
      aria-hidden="true"
      focusable="false"
    >
      <rect x={-5} y={-5} width={60} height={60} rx={8} fill="var(--icon-bg)" />
      {(ICONS[id] ?? generic)()}
    </svg>
  );
}
