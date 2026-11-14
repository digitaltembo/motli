import { BasicDictionary } from "./Dictionary";
import { Repl } from "./Repl";
import { Tile, TileSet } from "./TileSet";
import { Label, State } from "./types";

export function dictionary(...words: string[]) {
  return new BasicDictionary(words.map((word) => ({ word })));
}

/** A bag holding exactly the provided letters, each with the provided score (default 1) */
export function bag(letters: string, scores: Record<string, number> = {}) {
  return new TileSet(
    "bag",
    letters.split("").map((l) => new Tile([l], { score: scores[l] ?? 1 })),
  );
}

/** Feeds lines into a repl for the state, as a player would type them */
export function play(state: State, ...lines: string[]): State {
  const r = new Repl(state);
  for (const line of lines) {
    r.handleInput(line);
  }
  return r.state;
}

export function tileSet(s: State, name: string): TileSet {
  const t = s.tileSets.find((t) => t.name === name);
  if (t == null) {
    throw new Error(`no tile set ${name}`);
  }
  return t;
}

export function labelKeys(labels: Label[] = []) {
  return labels.map((l) => (typeof l === "string" ? l : l.key));
}

export function invalidKeys(s: State) {
  return labelKeys(s.invalidities.map(({ label }) => label));
}

/** Replaces the hand's tiles with the provided letters */
export function setHand(
  s: State,
  name: string,
  letters: string,
  scores: Record<string, number> = {},
) {
  const hand = tileSet(s, name);
  hand.tiles = letters
    .split("")
    .map((l) => new Tile([l], { score: scores[l] ?? 1 }));
}

/** Rows of a 2d tile set as strings, with "." for empty cells */
export function rows(t: TileSet) {
  const out: string[] = [];
  for (let r = 0; r < t.height; r++) {
    out.push(
      t.tiles
        .slice(r * t.width, (r + 1) * t.width)
        .map((tile) => (tile.empty ? "." : tile.values[0]))
        .join(""),
    );
  }
  return out;
}
