import { State } from "../../types";
import { TileSet } from "../../TileSet";
import { enterRule } from "../../rules/events";
import {
  addMessages,
  addValidationErrors,
  announce,
  getTileSet,
  getVar,
} from "../../rules/utils";
import { currentPlayer, isMultiplayer } from "../../rules/turns";
import { component, setRef, titleOf } from "./table";

function formatTime(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, "0")}`;
}

export const timeLimit = component<{ seconds: number }>({
  name: "time-limit",
  section: "end",
  doc: "The game ends once time runs out; plays entered late don't count",
  params: {
    seconds: {
      type: "number",
      default: 180,
      doc: "Seconds to play; 0 for no limit",
    },
  },
  build: (p, g) => {
    if (p.seconds <= 0) {
      return;
    }
    const endsAt = g.clock() + p.seconds * 1000;
    g.endsAt = endsAt;
    g.rule(
      "first",
      enterRule({
        id: "timeLimit",
        label: "rules.timeLimit",
        handle: (s: State) => {
          const remaining = endsAt - g.clock();
          if (remaining <= 0) {
            return g.finish(
              isMultiplayer(s)
                ? announce(s, "message.timeUp")
                : addMessages(s, "message.timeUp"),
            );
          }
          return addMessages(s, {
            key: "message.timeLeft",
            opts: { time: formatTime(remaining) },
          });
        },
      }),
    );
    const minutes = p.seconds / 60;
    g.describe(
      "end",
      `You have ${Number.isInteger(minutes) ? `${minutes} minute${minutes === 1 ? "" : "s"}` : `${p.seconds} seconds`}.`,
    );
  },
});

export const idleTurns = component<{
  rounds: number;
  when: "always" | "bag-empty";
  bag: string;
}>({
  name: "idle-turns",
  section: "end",
  doc: "With several players, the game ends when every player goes some turns in a row without playing (passing or swapping)",
  params: {
    rounds: {
      type: "number",
      default: 2,
      doc: "Turns in a row each player goes without playing",
    },
    when: {
      type: "choice",
      choices: ["always", "bag-empty"],
      default: "always",
      doc: "Only once the bag is empty, or any time",
    },
    bag: { type: "string", default: "bag", doc: "The bag" },
  },
  build: (p, g) => {
    g.afterIdleTurn((s) => {
      const players = s.players?.length ?? 0;
      if (
        !isMultiplayer(s) ||
        getVar(s, "idle", 0) < p.rounds * players ||
        (p.when === "bag-empty" && getTileSet(s, p.bag)?.filledCount !== 0)
      ) {
        return s;
      }
      return g.finish(addMessages(s, "message.allPassed"));
    });
    if (g.definition.players.max > 1) {
      g.describe(
        "end",
        `${p.when === "bag-empty" ? "Once the tiles run out, the" : "The"} game ends when every player ${p.rounds === 1 ? "passes" : `goes ${p.rounds} turns`} in a row without playing.`,
      );
    }
  },
});

export const shuffle = component<{ set: string; keepFirst: number }>({
  name: "shuffle",
  section: "anytime",
  doc: "/shuffle: shuffle your tiles",
  params: {
    set: { type: "string", default: "hand", doc: "The tiles to shuffle" },
    keepFirst: {
      type: "number",
      default: 0,
      doc: "How many tiles at the start to leave where they are (e.g. a puzzle's required tiles)",
    },
  },
  build: (p, g) => {
    const set = setRef(g, p.set);
    const title = titleOf(g, p.set);
    g.command(
      "shuffle",
      {
        doc: `shuffle your ${p.keepFirst ? `${title}'s outer letters` : title}`,
      },
      (s) => {
        const tiles = getTileSet(s, set);
        if (tiles && p.keepFirst > 0) {
          const outer = new TileSet("outer", tiles.tiles.slice(p.keepFirst));
          outer.shuffle();
          tiles.tiles = [...tiles.tiles.slice(0, p.keepFirst), ...outer.tiles];
        } else {
          tiles?.shuffle();
        }
        return s;
      },
    );
  },
});

export const pass = component<Record<string, never>>({
  name: "pass",
  section: "instead",
  doc: "/pass: skip your turn",
  params: {},
  build: (_, g) => {
    g.computerOtherwise((s) => (isMultiplayer(s) ? [{ input: "/pass" }] : []));
    g.command("pass", { doc: "skip your turn" }, (s) =>
      isMultiplayer(s)
        ? g.endTurn(
            addMessages(s, {
              key: "message.passed",
              opts: { name: currentPlayer(s)?.name ?? "" },
            }),
          )
        : addValidationErrors(s, { label: "invalid.soloPass" }),
    );
  },
});

export const end = component<{ doc: string | null }>({
  name: "end",
  section: "anytime",
  doc: "/end: finish the game now",
  params: {
    doc: {
      type: "string",
      default: null,
      doc: "What /end is described as",
    },
  },
  build: (p, g) => {
    g.command(
      "end",
      {
        doc:
          p.doc ??
          (g.order === "together" && g.definition.players.max > 1
            ? "finish early (for everyone, with several players)"
            : "finish the game"),
      },
      g.finish,
    );
  },
});
