export { reset } from "./submit/reset";

export { applyLetterScores } from "./submit/scores/applyLetterScores";
export { LETTER_COUNT_SCORE } from "./submit/scores/letterCountScore";
export { LETTER_SCORE } from "./submit/scores/letterScore";
export { SUBMISSION_SCORE } from "./submit/scores/submissionScore";

export { bonusPredicate } from "./modifiers/bonusPredicate";

export { noRepeats } from "./validators/noRepeats";
export { realWord } from "./validators/realWord";
export { requirePredicate } from "./validators/requirePredicate";
export { clear } from "./submit/clear";
export { requireStagedLength } from "./validators/requireStagedLength";

export * from "./grid/coords";
export {
  namedLines,
  notation2d,
  placeWord,
  NOTATION_2D,
} from "./grid/placeWord";
export type { Notation, PlaceWordOpts } from "./grid/placeWord";
export {
  requireEmpty,
  stagedConnected,
  stagedWordsValid,
  wholeGridValid,
} from "./grid/validators";
export { PREMIUM, scoreStagedWords } from "./grid/scoreStaged";
export { refillHand, takeFromHand } from "./grid/handRules";
export { shuffleTiles } from "./commands/shuffleTiles";
export { commandRule } from "./events";
export { runCommand, evaluateEvent, handledEvent } from "./utils";
export * from "./turns";
export { requireLetter, requireMinWordLength } from "./validators/wordShape";
