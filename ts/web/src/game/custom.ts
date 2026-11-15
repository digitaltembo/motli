import { useSyncExternalStore } from "react";
import {
  BUILTIN_GAME_FILES,
  builtinGames,
  GameDefinition,
  GameLibrary,
} from "@motli/core";
import { say } from "../text";

/**
 * Games written in the editor, kept in this browser as their YAML. They're played like the
 * built-in games, and hosting one online sends its definition to the other players
 */

const KEY = "motli.customGames";

export type CustomGame = { text: string; definition: GameDefinition };

function read(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter((t): t is string => typeof t === "string")
      : [];
  } catch {
    return [];
  }
}

function parse(texts: string[]): CustomGame[] {
  const out: CustomGame[] = [];
  for (const text of texts) {
    try {
      out.push({ text, definition: new GameLibrary().add(text) });
    } catch {
      // a game that no longer reads (e.g. written for another version) is left out
    }
  }
  return out;
}

let games: CustomGame[] = parse(read());
const listeners = new Set<() => void>();

function save(next: CustomGame[]) {
  games = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next.map((g) => g.text)));
  } catch {
    // kept for this visit only
  }
  listeners.forEach((l) => l());
}

export function customGames(): CustomGame[] {
  return games;
}

export function customGame(id: string): CustomGame | undefined {
  return games.find((g) => g.definition.id === id);
}

/** The custom games, re-rendering when they change */
export function useCustomGames(): CustomGame[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => games,
  );
}

/**
 * Saves a game, replacing the one it was edited from (if its id changed) and any other with
 * the same id. Its id can't be a built-in game's
 */
export function saveCustomGame(text: string, editing?: string): GameDefinition {
  const definition = new GameLibrary().add(text);
  if (builtinGames().get(definition.id)) {
    throw new Error(say("custom.builtinId", { id: definition.id }));
  }
  save([
    ...games.filter(
      (g) => g.definition.id !== definition.id && g.definition.id !== editing,
    ),
    { text, definition },
  ]);
  return definition;
}

export function deleteCustomGame(id: string) {
  save(games.filter((g) => g.definition.id !== id));
}

/** The YAML to start editing from: a custom game's own, or a copy of a built-in one */
export function sourceFor(id: string): { text: string; editing?: string } {
  const custom = customGame(id);
  if (custom) {
    return { text: custom.text, editing: id };
  }
  const builtin = BUILTIN_GAME_FILES[`${id}.yaml`];
  if (builtin == null) {
    return { text: BLANK };
  }
  const def = builtinGames().require(id);
  // a copy, under a name of its own (the editor's schema hints replace the editor comment)
  const text = builtin
    .replace(/^# yaml-language-server:.*\n/m, "")
    .replace(/^id: .*$/m, `id: my-${id}`)
    .replace(/^name: .*$/m, `name: My ${def.name}`);
  return { text };
}

/** A small game to start from */
const BLANK = `schema: 1
id: my-game
name: My Game
description: Make words from a grid of letters.

table:
  dealt-grid:
    size: 4

turn:
  play:
    make:
      trace:
    check:
      min-length:
        length: 3
      real-words:
      not-repeated:
    score:
      by-length:

anytime:
  words:
  end:
`;
