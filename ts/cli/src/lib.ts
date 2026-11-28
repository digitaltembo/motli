/** Pieces of the CLI that other terminal surfaces (e.g. the TUI) can reuse */
export { parseArgs, GAMES } from "./parseArgs";
export type { Args } from "./parseArgs";
export { createGame, gameStarter, shareToFile } from "./games";
export { suggestion } from "./repl";
export { chatLine } from "./netRepl";
export { DEFAULT_SOCKET } from "./parseArgs";
export { renderScores, renderStatus, renderTiles } from "./display";
export type { RenderOpts } from "./display";
export { help, t } from "./labels";
export { say } from "./text";
export type { TextKey } from "./text";
export {
  playsOnline,
  startNetSession,
  waitForPlayers,
  socketChannel,
  hostRelay,
  shutdown,
} from "./net";
export { dataChannel, createInvite, acceptInvite } from "./webrtc";
export {
  gameConfig,
  listGames,
  loadDefinition,
  parseGameConfig,
  prepareGame,
} from "./games";
export type { GameConfig } from "./games";
