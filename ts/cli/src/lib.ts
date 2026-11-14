/** Pieces of the CLI that other terminal surfaces (e.g. the TUI) can reuse */
export { parseArgs, GAMES } from "./parseArgs";
export type { Args } from "./parseArgs";
export { createGame } from "./games";
export { TURN_BASED_GAMES, NETWORK_GAMES, DEFAULT_SOCKET } from "./parseArgs";
export { renderScores, renderStatus, renderTiles } from "./display";
export type { RenderOpts } from "./display";
export { help, t } from "./labels";
export {
  startNetSession,
  waitForPlayers,
  socketChannel,
  hostRelay,
  shutdown,
} from "./net";
export { dataChannel, createInvite, acceptInvite } from "./webrtc";
export { gameConfig, parseGameConfig, prepareGame } from "./games";
export type { GameConfig } from "./games";
