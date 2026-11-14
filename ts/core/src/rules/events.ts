import { Rule, State } from "../types";

type SingleEventRule<
  EventType extends string,
  Id extends string,
  RuleType extends Rule<EventType, Id> = Rule<EventType, Id>,
> = Omit<RuleType, "handledEvents" | "handle"> & {
  handle?: (state: State, ...content: string[]) => State | false;
};

type EventlessRule<
  EventType extends string,
  Id extends string,
  RuleType extends Rule<EventType, Id> = Rule<EventType, Id>,
> = Omit<RuleType, "handledEvents">;

function registerEvent<EventType extends string>(handledEvent: EventType) {
  const handledEvents = new Set([handledEvent]);
  return <
    Id extends string,
    RuleType extends Rule<EventType, Id> = Rule<EventType, Id>,
  >(
    r: SingleEventRule<EventType, Id, RuleType>,
  ): RuleType => {
    const handle = r.handle;
    return {
      ...r,
      handledEvents,
      handle: handle
        ? (_: EventType, state: State, ...content: string[]) =>
            handle(state, ...content)
        : undefined,
    } as RuleType;
  };
}

function _registerEvents<EventType extends string>(
  handledEvents: Set<EventType>,
) {
  return <Id extends string>(r: EventlessRule<EventType, Id>) => ({
    ...r,
    handledEvents,
  });
}

const SUBMISSION = "submit";
export type SubmitEvent = typeof SUBMISSION;
/**
 * Submission rules handle SubmissionEvents, which should be thrown to
 * mark a play, with no content. Submission rules may throw an error in evaluation,
 * meaning that the play was invalid. On success, they should update the game
 * state and update scores
 */
export const submissionRule = registerEvent<SubmitEvent>(SUBMISSION);

const ENTER = "enter";
type EnterEvent = typeof ENTER;
/**
 * Enter rules handle the entry of a string of characters into the field of play.
 * They are not final plays, but attempts at something like a final play
 * (and may trigger a follow up automatic submission). The event payload will be
 * a single string comprising the submission
 */
export const enterRule = registerEvent<EnterEvent>(ENTER);

const VALIDATE = "validate";
type ValidationEvent = typeof VALIDATE;
/**
 * Validation rules are triggered before submission
 */
export const validationRule = registerEvent<ValidationEvent>(VALIDATE);

export const SCORE_BY_LETTER = "scoreByLetter";
type ScoreByLetterEvent = typeof SCORE_BY_LETTER;
/**
 * ScoreByLetter events are triggered while accumulating scores for each letter
 * in the submitted play areas. The payload consists of an array of the ids of the tiles,
 * up until the "current" tile being scored.
 * It is triggered by the applyLetterScores rule
 */
export const scoreByLetterRule =
  registerEvent<ScoreByLetterEvent>(SCORE_BY_LETTER);

/**
 * Rules for game-specific commands, e.g. "/peel" or "/flip" typed into a repl. The payload
 * is whatever arguments followed the command
 */
export function commandRule<EventType extends string>(event: EventType) {
  return registerEvent<EventType>(event);
}
