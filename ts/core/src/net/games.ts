import { State } from "../types";
import {
  GameData,
  GameDefinition,
  isMultiplayerGame,
  makeGame,
  needsTiles,
} from "../games";
import { resolveOptions } from "../games/definition";
import { checkDefinition } from "../games/library";
import { t } from "../text";

export type { GameData };
export { needsTiles };

/** Whether the game can be played online: by several players, taking turns or at once */
export function isNetworkGame(def: GameDefinition) {
  return isMultiplayerGame(def);
}

/**
 * The settings that decide what game is made, as sent to every player of a networked game,
 * so that each surface makes exactly the same game. The game's whole definition is sent,
 * so players can join games their surface doesn't have (e.g. one the host wrote). Where to
 * find the dictionary and tiles is up to each surface: a file path from a terminal, a file
 * name from a browser
 */
export type GameConfig = {
  /** The game's id */
  game: string;
  /** The game's whole definition */
  definition: GameDefinition;
  /** The settings chosen for its options */
  options: Record<string, unknown>;
  dictionary: string;
  tiles?: string;
  answers?: string;
};

const isMap = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v);

/**
 * Checks game settings received from another player: the definition must only use known
 * components, with parameters they accept, and the settings must suit its options
 */
export function parseGameConfig(raw: unknown): GameConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  const str = (k: string) =>
    c[k] == null || typeof c[k] === "string" ? (c[k] as string) : undefined;
  if (
    typeof c.game !== "string" ||
    typeof c.dictionary !== "string" ||
    !isMap(c.definition) ||
    !isMap(c.options ?? {})
  ) {
    throw new Error(t("net.invalidSettings"));
  }
  // checked just as if it were read from YAML
  const definition = checkDefinition({ ...c.definition, id: c.game });
  if (!isNetworkGame(definition)) {
    throw new Error(
      t({ key: "net.notOnline", opts: { game: definition.name } }),
    );
  }
  const options = resolveOptions(
    definition,
    (c.options ?? {}) as Record<string, unknown>,
  );
  return {
    game: c.game,
    definition,
    options,
    dictionary: c.dictionary,
    tiles: str("tiles"),
    answers: str("answers"),
  };
}

/**
 * A function that makes the game synchronously, so in networked games it can be made with
 * the shared random source. Players are names, or how many there are; games played alone
 * ignore them
 */
export function gameMaker(
  config: Pick<GameConfig, "definition" | "options">,
  data: GameData,
): (
  players?: string[] | number,
  overrides?: Record<string, Record<string, unknown>>,
) => State {
  const { definition, options } = config;
  if (needsTiles(definition) && !data.tiles) {
    // fail now, rather than when the game starts
    throw new Error(t("net.needsTiles"));
  }
  // check the settings now too
  resolveOptions(definition, options);
  return (players, overrides) =>
    makeGame(definition, data, {
      players: definition.players.max > 1 ? players : undefined,
      options,
      overrides,
    });
}
