import { BUILTIN_GAME_FILES } from "./builtin";
import { GameLibrary } from "./library";

export * from "./types";
export type { BuildOpts, GameData } from "./builder";
export { GameBuilder } from "./builder";
export {
  checkDefinition,
  COMPONENTS,
  componentAt,
  GameLibrary,
  isMultiplayerGame,
  makeGame,
  needsTiles,
} from "./library";
export type { MakeGameOpts } from "./library";
export {
  countRange,
  optionValues,
  parseDefinition,
  resolveOptions,
} from "./definition";
export { gameSchema } from "./schema";
export { BUILTIN_GAME_FILES };

let builtin: GameLibrary | undefined;

/** The games that come with motli, from games/*.yaml */
export function builtinGames(): GameLibrary {
  builtin ??= new GameLibrary(BUILTIN_GAME_FILES);
  return builtin;
}
