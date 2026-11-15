/**
 * Bundles the game definitions in games/*.yaml into src/games/builtin.ts, so every surface
 * (browsers included) has them without reading files, and writes games/COMPONENTS.md, the
 * reference for what games can be made of, and games/game.schema.json, which editors use to
 * check and complete game files. Run with `npm run games` after changing either;
 * a test checks they're current
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  builtinSource,
  componentReference,
  GAMES_DIR,
  schemaSource,
} from "./files";

writeFileSync(join(__dirname, "builtin.ts"), builtinSource());
writeFileSync(join(GAMES_DIR, "COMPONENTS.md"), componentReference());
writeFileSync(join(GAMES_DIR, "game.schema.json"), schemaSource());
console.log(
  "Wrote src/games/builtin.ts, games/COMPONENTS.md and games/game.schema.json",
);
