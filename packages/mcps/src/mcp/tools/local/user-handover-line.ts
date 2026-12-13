import type { ToolProgressReporter } from "../../../shared/types.js";
import {
  type IRunUserHandover,
  type RunUserHandoverListener,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
} from "../../local/services/studio-user-handover-types.js";
import type { IRunResult } from "../../local/types/run-result-storage-types.js";
import {
  INPUT_REQUEST_ANSWER_PLACE_SENTENCE,
  INPUT_REQUEST_ANSWERED_LABEL,
  INPUT_REQUEST_CANCELLED_LABEL,
  INPUT_REQUEST_TIMED_OUT_LABEL,
  INPUT_REQUEST_WAITING_LABEL,
  USER_HANDOVER_ANSWER_PLACES_SENTENCE,
  USER_HANDOVER_OUTCOME_LABELS,
  USER_HANDOVER_RESUMED_LABELS,
  USER_HANDOVER_STOPPED_LABELS,
  USER_HANDOVER_WAITING_LABEL,
  USER_HANDOVER_WITH_MESSAGE_SUFFIX,
} from "./user-handover-line-constants.js";

function formatWaitingLine(userHandover: IRunUserHandover): string {
  const { inputRequest } = userHandover;
  const screenshotSentence = userHandover.screenshotPath ? ` Screenshot: ${userHandover.screenshotPath}` : "";
  if (inputRequest === undefined) {
    const answerSentence = userHandover.handoverId ? ` ${USER_HANDOVER_ANSWER_PLACES_SENTENCE}` : "";
    return `${USER_HANDOVER_WAITING_LABEL}: ${userHandover.instruction}${screenshotSentence}${answerSentence}`;
  }
  const detailSentences = [
    inputRequest.content ? `Content: ${inputRequest.content}` : "",
    inputRequest.destination ? `Where: ${inputRequest.destination}` : "",
    inputRequest.site ? `Site: ${inputRequest.site}` : "",
  ]
    .filter(Boolean)
    .map((detailSentence) => ` ${detailSentence}.`)
    .join("");
  return `${INPUT_REQUEST_WAITING_LABEL} (${inputRequest.kind}): ${inputRequest.prompt}${detailSentences}${screenshotSentence} ${INPUT_REQUEST_ANSWER_PLACE_SENTENCE}`;
}

function formatInputRequestOutcomeLabel(userHandover: IRunUserHandover, outcome: UserHandoverOutcomeEnum): string {
  if (outcome === UserHandoverOutcomeEnum.TimedOut) return INPUT_REQUEST_TIMED_OUT_LABEL;
  if (outcome === UserHandoverOutcomeEnum.StoppedByPerson) return INPUT_REQUEST_CANCELLED_LABEL;
  if (outcome !== UserHandoverOutcomeEnum.Resumed) return USER_HANDOVER_OUTCOME_LABELS[outcome];
  const secretEntry = userHandover.secretEntry;
  const entrySentence = secretEntry
    ? `: ${secretEntry.kind} for ${secretEntry.site} (${secretEntry.hint}), entry ${secretEntry.name}`
    : "";
  return `${INPUT_REQUEST_ANSWERED_LABEL}${entrySentence}`;
}

function formatOutcomeLabel(userHandover: IRunUserHandover): string {
  const { outcome, answeredFrom, inputRequest } = userHandover;
  if (outcome === undefined) return "";
  if (inputRequest !== undefined) return formatInputRequestOutcomeLabel(userHandover, outcome);
  if (answeredFrom === undefined) return USER_HANDOVER_OUTCOME_LABELS[outcome];
  if (outcome === UserHandoverOutcomeEnum.StoppedByPerson) return USER_HANDOVER_STOPPED_LABELS[answeredFrom];
  if (outcome !== UserHandoverOutcomeEnum.Resumed) return USER_HANDOVER_OUTCOME_LABELS[outcome];
  return `${USER_HANDOVER_RESUMED_LABELS[answeredFrom]}${userHandover.withMessage ? USER_HANDOVER_WITH_MESSAGE_SUFFIX : ""}`;
}

/**
 * Format the line that says where a handover or input request stands. A message or answer the person gave is never
 * repeated; a secret is named by its entry's metadata only.
 *
 * @returns The waiting line or the outcome line; empty for an ended handover with no outcome.
 *
 * Output shape: `Waiting for you in the Muggle Test window: Type the code X texted you, then click Resume Screenshot: C:/…png Answer here or in the Muggle Test window.`,
 * or `Handover at step 3: Resumed from the coding agent's chat, with a message`
 */
export function formatUserHandoverLine(userHandover: IRunUserHandover): string {
  if (userHandover.state === UserHandoverStateEnum.Waiting) return formatWaitingLine(userHandover);
  const outcomeLabel = formatOutcomeLabel(userHandover);
  return outcomeLabel ? `Handover at step ${userHandover.stepNumber}: ${outcomeLabel}` : "";
}

/**
 * Format a stored run's handover line.
 *
 * @returns The line, or an empty string when the run had no handover or ended while Studio still reported a wait,
 * since nobody waits for the person once the run is over.
 */
export function formatRunUserHandoverLine(runResult: Pick<IRunResult, "status" | "userHandover">): string {
  const { userHandover } = runResult;
  if (userHandover === undefined) return "";
  const isRunInProgress = runResult.status === "pending" || runResult.status === "running";
  if (userHandover.state === UserHandoverStateEnum.Waiting && !isRunInProgress) return "";
  return formatUserHandoverLine(userHandover);
}

/**
 * Build the listener that sends the calling host one progress update per handover change: the waiting line when
 * the wait starts, the outcome line when it ends.
 *
 * @returns The listener, or undefined when the call asked for no progress updates.
 */
export function createUserHandoverProgressListener(
  reportProgress: ToolProgressReporter | undefined,
): RunUserHandoverListener | undefined {
  if (reportProgress === undefined) return undefined;
  return (userHandover: IRunUserHandover) => {
    const handoverLine = formatUserHandoverLine(userHandover);
    if (handoverLine !== "") void reportProgress(handoverLine);
  };
}
