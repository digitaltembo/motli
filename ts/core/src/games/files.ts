import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPONENT_LIST } from "./library";
import { dashed } from "./definition";
import { SECTIONS } from "./types";
import { gameSchema } from "./schema";

/** The JSON Schema for game files, as written to games/game.schema.json */
export function schemaSource() {
  return JSON.stringify(gameSchema(), null, 2) + "\n";
}

export const GAMES_DIR = join(__dirname, "../../games");

/** The YAML of every game in games/, by file name */
export function gameFiles(dir = GAMES_DIR): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith(".yaml"))
      .sort()
      .map((f) => [f, readFileSync(join(dir, f), "utf8")]),
  );
}

export function builtinSource() {
  return `// Generated from games/*.yaml by \`npm run games\`; edit those instead

/** The YAML of each built-in game, by file name */
export const BUILTIN_GAME_FILES: Record<string, string> = ${JSON.stringify(gameFiles(), null, 2)};
`;
}

const HEADINGS: Record<string, string> = {
  table: "The table: tiles and boards set out before play",
  start: "As each turn starts",
  make: "Making a play: how a word is made (one per game)",
  check: "Checking a play: what it must satisfy",
  score: "Scoring a play",
  then: "After a play",
  commit: "Committing plays",
  instead: "Instead of playing: what uses up a turn",
  anytime: "Any time: commands that don't use up a turn",
  end: "The end: how games finish",
};

export function componentReference() {
  const lines = [
    "<!-- Generated from the components' own docs by `npm run games`; edit those instead -->",
    "",
    "# Components",
    "",
    "What games are made of. Each is listed under the part of a game's YAML it goes in, with the parameters it takes (written with dashes, e.g. `min-length`) and their defaults. See [README.md](README.md) for how games are written.",
  ];
  for (const { section, path } of SECTIONS) {
    lines.push("", `## ${HEADINGS[section]}`, "", `\`${path.join(".")}\``);
    for (const c of COMPONENT_LIST.filter((c) => c.section === section)) {
      lines.push("", `### ${c.name}`, "", `${c.doc}.`);
      const params = Object.entries(c.params);
      if (params.length) {
        lines.push("", "| Parameter | Default | |", "| --- | --- | --- |");
        for (const [name, spec] of params) {
          const def =
            spec.default === undefined
              ? "*required*"
              : `\`${JSON.stringify(spec.default)}\``;
          lines.push(
            `| \`${dashed(name)}\` | ${def} | ${spec.doc.replace(/\|/g, "\\|").replace(/\n/g, " ")} |`,
          );
        }
      }
    }
  }
  return lines.join("\n") + "\n";
}
