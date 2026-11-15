export { actingAs, canPlay, computerMove, playInput } from "./computer";
export type {
  Candidate,
  ComputerOpts,
  ComputerPlay,
  ComputerPlayer,
  MoveFinder,
} from "./computer";
export { Lexicon, lexiconOf, wordsFrom, countLetters } from "./lexicon";
export {
  anagramPlays,
  guesses,
  hiddenWordMarks,
  placements,
  spelledWords,
  tracedWords,
} from "./finders";
export type { Placement, PlacementOpts } from "./finders";
export { planToEmptyHand } from "./plans";
export { ComputerPeer, DIFFICULTIES, DIFFICULTY_NAMES } from "./peer";
export type { ComputerPeerOpts, Difficulty, DifficultyName } from "./peer";
