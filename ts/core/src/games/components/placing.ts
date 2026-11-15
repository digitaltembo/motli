import { Tile } from "../../TileSet";
import { State } from "../../types";
import { submissionRule } from "../../rules/events";
import {
  namedLines,
  Notation,
  NOTATION_2D,
  notation2d,
  placeWord,
} from "../../rules/grid/placeWord";
import {
  requireEmpty,
  stagedConnected,
  stagedWordsValid,
  wholeGridValid,
} from "../../rules/grid/validators";
import {
  Bonus,
  scoreStagedWords,
  ScoreOpts,
} from "../../rules/grid/scoreStaged";
import { takeFromHand } from "../../rules/grid/handRules";
import {
  Line,
  LINES_2D,
  LineName,
  parsePosition,
  runsFormedBy,
  shape,
  spell,
  step,
} from "../../rules/grid/coords";
import {
  addMessages,
  addValidationErrors,
  announce,
  evaluateEvent,
  getTileSet,
  TileSetIdentifier,
} from "../../rules/utils";
import { addScore, currentPlayer, isMultiplayer } from "../../rules/turns";
import { component, setRef, tileValue } from "./table";
import { ndNotation } from "./boards";
import { GameBuilder } from "../builder";
import { placements } from "../../computer/finders";
import { planToEmptyHand } from "../../computer/plans";

const LINE_NAMES = Object.keys(LINES_2D);

/** What place provides to the checks and scoring that go with it */
export type Placing = {
  /** The board, by name */
  to: string;
  grid: TileSetIdentifier;
  lines?: Line[];
};

/** The board words are placed on, from the place component */
export function placing(g: GameBuilder, by: string): Placing {
  return g.service<Placing>("place", `${by} (which goes with place)`);
}

export const place = component<{
  from: string;
  to: string;
  lines: string[] | null;
  diagonals: boolean;
  centerFirst: boolean;
  maxChoices: number;
}>({
  name: "place",
  section: "make",
  doc: "Place a word on a board with tiles from a rack, as '<word> [position]'. Without a position, the places it fits (passing the checks) are offered",
  params: {
    from: { type: "string", default: "hand", doc: "The rack tiles come from" },
    to: { type: "string", default: "board", doc: "The board they go on" },
    lines: {
      type: "strings",
      default: null,
      doc: `Which ways words run on a 2d board: any of ${LINE_NAMES.join(", ")} (default across and down). On bigger boards, words run along every axis`,
    },
    diagonals: {
      type: "boolean",
      default: false,
      doc: "Whether words also run diagonally (on a 2d board), adding diagonal-down and diagonal-up to the lines",
    },
    centerFirst: {
      type: "boolean",
      default: false,
      doc: "Put a first word typed without a position in the middle of the board",
    },
    maxChoices: {
      type: "number",
      default: 9,
      doc: "Most places to offer when a word fits in several",
    },
  },
  build: (p, g) => {
    const board = g.tileSet(p.to);
    const dimensions = shape(board).length;
    let lines: Line[] | undefined;
    let notation: Notation;
    if (p.diagonals) {
      if (dimensions !== 2) {
        throw new Error("Words only run diagonally on 2d boards");
      }
      const diagonal = ["diagonal-down", "diagonal-up"];
      p.lines = [
        ...(p.lines ?? ["across", "down"]).filter((l) => !diagonal.includes(l)),
        ...diagonal,
      ];
    }
    if (p.lines) {
      const bad = p.lines.filter((l) => !LINE_NAMES.includes(l));
      if (bad.length || dimensions !== 2 || p.lines.length === 0) {
        throw new Error(
          `place lines are for 2d boards, and are some of ${LINE_NAMES.join(", ")}`,
        );
      }
      lines = namedLines(p.lines as LineName[]);
      notation = notation2d(p.lines as LineName[]);
    } else {
      notation = dimensions === 2 ? NOTATION_2D : ndNotation(dimensions);
    }
    const hand = setRef(g, p.from);
    const grid = setRef(g, p.to);
    g.provide("place", { to: p.to, grid, lines } satisfies Placing);
    g.realWordsRule = stagedWordsValid(grid, lines);
    g.setPlayedWords((s) => {
      const b = getTileSet(s, grid);
      return b
        ? runsFormedBy(b, s.staged?.[b.name] ?? [], lines).map((r) =>
            spell(b, r),
          )
        : [];
    });
    // once the checks and scoring are known: places are offered where they pass the
    // checks, best scoring first
    g.onFinalize(() => {
      const scoring = g.hasService(`scoring:${p.to}`)
        ? g.service<ScoreOpts>(`scoring:${p.to}`, "place")
        : undefined;
      g.rule(
        "enter",
        placeWord(hand, grid, {
          candidateRules: g.checkRules(),
          centerFirstAt: p.centerFirst
            ? g.service<number>(`center:${p.to}`, "place")
            : undefined,
          maxChoices: p.maxChoices,
          notation,
          lines,
          scoring,
        }),
      );
    });
    // the computer places the best scoring word it finds (or without scoring, the longest)
    const startCell = () =>
      [`start:${p.to}`, `center:${p.to}`]
        .filter((k) => g.hasService(k))
        .map((k) => g.service<number>(k, "place"))[0];
    g.onFinalize(() => {
      const scoring = g.hasService(`scoring:${p.to}`)
        ? g.service<ScoreOpts>(`scoring:${p.to}`, "place")
        : undefined;
      const start = startCell();
      g.computerPlays((s) =>
        placements(s, {
          hand,
          board: grid,
          lines,
          notation,
          start,
          scoring,
        }).map((c) => ({ input: c.input, value: c.points ?? c.placed.length })),
      );
    });
    g.ui.mode = "place";
    if (p.lines) {
      g.ui.lines = p.lines;
    }

    const at = (axis: number) =>
      notation.format({
        start:
          dimensions === 2
            ? [7, 7]
            : Array.from({ length: dimensions }, () => 3),
        axis,
      });
    const from =
      dimensions === 2
        ? "from row 8 column h"
        : `from ${[...Array(Math.min(dimensions, 3))].map((_, i) => `${notation.axisName(i)}=4`).join(", ")}${dimensions > 3 ? "..." : ""}`;
    const examples: [string, string][] = [
      [
        "",
        "wherever it fits (if there are several places, pick from a numbered list)",
      ],
      ...(dimensions === 2
        ? (p.lines ?? ["across", "down"]).map(
            (name, axis): [string, string] => [
              at(axis),
              `${name.replace("-", "ly ")} ${name === "down" ? "from column h row 8" : from}`,
            ],
          )
        : [
            [
              at(0),
              `along ${notation.axisName(0)} ${from} (or any other axis: ${[...Array(dimensions - 1)].map((_, i) => notation.axisName(i + 1)).join(", ")})`,
            ] as [string, string],
          ]),
    ];
    const width = Math.max(...examples.map(([pos]) => pos.length)) + 9;
    g.describe(
      "rules",
      [
        `Place a word with '<word> [position]', spelling out the whole word, including letters already on the ${board.display?.title ?? p.to}:`,
        ...examples.map(
          ([pos, doc]) =>
            `  ${`'hello${pos ? ` ${pos}` : ""}'`.padEnd(width)}${doc}`,
        ),
        p.lines?.some((l) => l.startsWith("diagonal"))
          ? "Tiles touching diagonally count as touching, and diagonal runs of letters must be words too."
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  },
});

export const connected = component<Record<string, never>>({
  name: "connected",
  section: "check",
  doc: "A placed word must touch the tiles already on the board; the first must cover the board's start cell, if it has one",
  params: {},
  build: (_, g) => {
    const { to, grid, lines } = placing(g, "connected");
    const start = g.hasService(`start:${to}`)
      ? g.service<number>(`start:${to}`, "connected")
      : undefined;
    g.rule("check", stagedConnected(grid, start, lines));
    g.describe(
      "rules",
      `Each play must touch the tiles already played.${start != null ? " The first must cover the center." : ""}`,
    );
  },
});

export const wholeGrid = component<Record<string, never>>({
  name: "whole-grid",
  section: "check",
  doc: "After each play, the whole board must be one connected group of real words",
  params: {},
  build: (_, g) => {
    const { grid, lines } = placing(g, "whole-grid");
    g.rule("check", wholeGridValid(grid, lines));
    g.describe(
      "rules",
      "Every play must leave the whole grid connected and made of real words.",
    );
  },
});

export const letterValues = component<{
  bingo: { tiles: number; points: number } | null;
}>({
  name: "letter-values",
  section: "score",
  doc: "Each word a placed play forms scores its letters' values, with the board's bonus cells",
  params: {
    bingo: {
      type: "any",
      default: null,
      doc: "Extra points for playing this many tiles at once, e.g. {tiles: 7, points: 50}",
    },
  },
  build: (p, g) => {
    const { to, grid, lines } = placing(g, "letter-values");
    const bingo = p.bingo ?? { tiles: Infinity, points: 0 };
    const scoring: ScoreOpts = {
      bingoSize: bingo.tiles,
      bingoBonus: bingo.points,
      lines,
      bonuses: g.hasService(`bonuses:${to}`)
        ? g.service<Record<number, Bonus>>(`bonuses:${to}`, "letter-values")
        : {},
    };
    g.provide(`scoring:${to}`, scoring);
    g.rule("submit", scoreStagedWords(grid, scoring));
    g.ui.tileScores = true;
    g.describe(
      "rules",
      `Each word scores its letters' values.${p.bingo ? ` Playing ${bingo.tiles} tiles at once earns ${bingo.points} more.` : ""}`,
    );
  },
});

export const swap = component<{ from: string; to: string; minInBag: number }>({
  name: "swap",
  section: "instead",
  doc: "/swap <letters>: trade tiles from the rack for new ones from the bag, using up the turn",
  params: {
    from: { type: "string", default: "hand", doc: "The rack" },
    to: { type: "string", default: "bag", doc: "The bag" },
    minInBag: {
      type: "number",
      default: 7,
      doc: "Fewest tiles the bag must hold to swap",
    },
  },
  build: (p, g) => {
    const hand = setRef(g, p.from);
    g.computerOtherwise((s) => {
      const letters = getTileSet(s, hand)
        ?.tiles.filter((t) => !t.empty)
        .map((t) => t.values[0])
        .join("");
      return letters ? [{ input: `/swap ${letters}` }] : [];
    });
    g.command(
      "swap",
      {
        usage: "<letters>",
        doc: `exchange tiles with the ${g.tileSet(p.to).display?.title ?? p.to}`,
      },
      (s, ...args) => {
        const h = getTileSet(s, hand);
        const bag = getTileSet(s, p.to);
        const letters = args.join("").toLowerCase().split("");
        if (h == null || bag == null) {
          return addValidationErrors(s, { label: "invalid.invalidTileSet" });
        }
        if (letters.length === 0) {
          return addValidationErrors(s, { label: "invalid.swapFormat" });
        }
        if (bag.filledCount < p.minInBag) {
          return addValidationErrors(s, { label: "invalid.bagTooSmall" });
        }
        const returned: Tile[] = [];
        for (const letter of letters) {
          const tile = takeFromHand(s, hand, letter);
          if (tile == null) {
            return addValidationErrors(s, {
              label: { key: "invalid.notInHand", opts: { letter } },
            });
          }
          returned.push(tile);
        }
        // draw before returning so the same tiles can't be redrawn
        bag.drawInto(h, returned.length);
        returned.forEach((t) => bag.add(t));
        return g.endTurn(
          addMessages(s, {
            key: "message.swapped",
            opts: { count: `${returned.length}` },
          }),
        );
      },
    );
  },
});

export const outOfTiles = component<{ hand: string; bag: string }>({
  name: "out-of-tiles",
  section: "end",
  doc: "The game ends when a player uses their last tile with the bag empty; the others' leftover tiles go to them",
  params: {
    hand: { type: "string", default: "hand", doc: "Players' racks" },
    bag: { type: "string", default: "bag", doc: "The bag" },
  },
  build: (p, g) => {
    const hand = setRef(g, p.hand);
    g.afterPlay((s) => {
      const h = getTileSet(s, hand);
      const bag = getTileSet(s, p.bag);
      if (h?.filledCount !== 0 || bag?.filledCount !== 0) {
        return s;
      }
      if (isMultiplayer(s)) {
        // whoever went out gets the value of everyone else's tiles
        const out = s.turn ?? 0;
        const leftover = (s.players ?? []).reduce(
          (acc, _, i) =>
            i === out ? acc : acc + tileValue(getTileSet(s, `${p.hand}:${i}`)),
          0,
        );
        s = addScore(s, leftover, out);
      }
      return g.finish(s);
    });
    g.describe(
      "end",
      g.definition.players.max > 1
        ? "The game ends when a player uses their last tile with the bag empty, and gets the value of everyone else's leftover tiles."
        : "The game ends when you use your last tile with the bag empty.",
    );
  },
});

export const lift = component<{ from: string; to: string }>({
  name: "lift",
  section: "anytime",
  doc: "/lift <position> [count]: take tiles back from the grid into the hand",
  params: {
    from: { type: "string", default: "grid", doc: "The grid" },
    to: { type: "string", default: "hand", doc: "The hand" },
  },
  build: (p, g) => {
    const grid = setRef(g, p.from);
    const hand = setRef(g, p.to);
    g.command(
      "lift",
      {
        usage: "<position> [count]",
        doc: "return tiles from the grid to your hand (the next play must mend any gap)",
      },
      (s, notation, countArg) => {
        const gr = getTileSet(s, grid);
        const h = getTileSet(s, hand);
        const position = notation ? parsePosition(notation) : null;
        const count = countArg ? parseInt(countArg, 10) : 1;
        if (gr == null || h == null) {
          return addValidationErrors(s, { label: "invalid.invalidTileSet" });
        }
        if (position == null || !(count > 0)) {
          return addValidationErrors(s, { label: "invalid.liftFormat" });
        }
        const [dRow, dCol] = step(position.direction);
        let lifted = 0;
        for (let i = 0; i < count; i++) {
          const index = gr.indexOf(
            position.row + dRow * i,
            position.col + dCol * i,
          );
          if (index < 0 || gr.tiles[index].empty) {
            continue;
          }
          h.add(gr.swapIn(Tile.empty(), index), true);
          lifted++;
        }
        if (lifted === 0) {
          return addValidationErrors(s, { label: "invalid.nothingToLift" });
        }
        return s;
      },
    );
  },
});

export const swapTile = component<{ hand: string; bag: string; cost: number }>({
  name: "swap",
  section: "anytime",
  doc: "/swap <letter>: put a tile back, drawing more in exchange",
  params: {
    hand: { type: "string", default: "hand", doc: "The hand" },
    bag: { type: "string", default: "bag", doc: "Where tiles go back to" },
    cost: { type: "number", default: 3, doc: "Tiles drawn in exchange" },
  },
  build: (p, g) => {
    const hand = setRef(g, p.hand);
    g.computerOtherwise((s) =>
      [...new Set(getTileSet(s, hand)?.tiles.map((t) => t.values[0]) ?? [])]
        .filter(Boolean)
        .sort((a, b) => HARD_LETTERS.indexOf(b) - HARD_LETTERS.indexOf(a))
        .map((letter) => ({ input: `/swap ${letter}` })),
    );
    g.command(
      "swap",
      {
        usage: "<letter>",
        doc: `trade one tile for ${p.cost} from the ${g.tileSet(p.bag).display?.title ?? p.bag}`,
      },
      (s, letterArg) => {
        const b = getTileSet(s, p.bag);
        const h = getTileSet(s, hand);
        const letter = letterArg?.toLowerCase();
        if (b == null || h == null) {
          return addValidationErrors(s, { label: "invalid.invalidTileSet" });
        }
        if (!letter) {
          return addValidationErrors(s, { label: "invalid.swapTileFormat" });
        }
        if (b.filledCount < p.cost) {
          return addValidationErrors(s, { label: "invalid.bagTooSmall" });
        }
        const tile = takeFromHand(s, hand, letter);
        if (tile == null) {
          return addValidationErrors(s, {
            label: { key: "invalid.notInHand", opts: { letter } },
          });
        }
        const drawn = b.drawInto(h, p.cost);
        b.add(tile);
        s = addMessages(s, {
          key: "message.drew",
          opts: { letters: drawn.map((t) => t.toString()).join(" ") },
        });
        return isMultiplayer(s)
          ? announce(s, {
              key: "message.swappedTile",
              opts: { name: currentPlayer(s)?.name ?? "" },
            })
          : s;
      },
    );
  },
});

/** Letters from easiest to place to hardest, roughly by how often they're in words */
const HARD_LETTERS = "esiarntolcdugpmhbyfvkwzxjq";

function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

export const draw = component<{ hand: string; bag: string }>({
  name: "draw",
  section: "commit",
  doc: "Plays stay on the board, unscored, until /draw: once the hand is empty and the grid valid, everyone draws a tile; drawing when the tiles run out wins",
  params: {
    hand: { type: "string", default: "hand", doc: "Players' hands" },
    bag: { type: "string", default: "bag", doc: "Where tiles are drawn from" },
  },
  build: (p, g) => {
    const hand = setRef(g, p.hand);
    const { grid, lines } = placing(g, "draw");
    const players = g.players?.length ?? 1;
    // plays are checked as they're made, and submitted with /draw
    g.validateOnEnter = false;
    const startTime = g.clock();
    g.rule("validate", requireEmpty("hand", hand), wholeGridValid(grid, lines));
    // once place has said how to find placements: plan ones that use up the hand
    g.onFinalize(() => {
      const plays = g.computerPlaysSoFar();
      if (plays) {
        g.computerPlays((s) => planToEmptyHand(s, hand, plays));
      }
    });
    g.command(
      "draw",
      {
        doc: `when your hand is empty and the grid is valid, draw a tile (with the ${g.tileSet(p.bag).display?.title ?? p.bag} empty: you win)`,
      },
      (s) => evaluateEvent(s, "validate"),
    );
    g.rule(
      "submit",
      submissionRule({
        id: "drawAll",
        label: "rules.drawAll",
        handle: (s: State) => {
          const b = getTileSet(s, p.bag);
          const h = getTileSet(s, hand);
          if (b == null || h == null) {
            return s;
          }
          const tilesUsed = `${getTileSet(s, grid)?.filledCount ?? 0}`;
          const time = formatDuration(g.clock() - startTime);
          if (!isMultiplayer(s)) {
            if (b.filledCount === 0) {
              return addMessages(
                { ...s, over: true },
                { key: "message.usedAll", opts: { time, tiles: tilesUsed } },
              );
            }
            const drawn = b.drawInto(h, 1);
            return addMessages(
              { ...s, score: s.score.addToBase(1) },
              {
                key: "message.drawSolo",
                opts: { letters: drawn.map((t) => t.toString()).join(" ") },
              },
            );
          }
          const name = currentPlayer(s)?.name ?? "";
          if (b.filledCount < players) {
            return announce(
              { ...s, over: true },
              {
                key: "message.usedAllWinner",
                opts: { name, time, tiles: tilesUsed },
              },
            );
          }
          for (let i = 0; i < players; i++) {
            const each = getTileSet(s, `${p.hand}:${i}`);
            if (each) {
              b.drawInto(each, 1);
            }
          }
          return announce(addScore(s, 1), {
            key: "message.drawCalled",
            opts: { name, left: `${b.filledCount}` },
          });
        },
      }),
    );
    g.describe(
      "end",
      "Use every tile in your hand, then /draw to draw another. Drawing when the tiles have run out wins.",
    );
    g.describe(
      "multiplayer",
      "Everyone builds their own grid. A draw makes everyone draw a tile; the first to draw when there are fewer tiles left than players wins.",
    );
  },
});
