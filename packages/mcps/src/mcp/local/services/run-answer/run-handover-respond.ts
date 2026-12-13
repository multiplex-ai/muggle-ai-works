import { sealSecretValue } from "../secret-safe/secret-safe-crypto.js";
import { getRunResultStorageService } from "../run-result-storage-service.js";
import {
  InputRequestKindEnum,
  type IInputRequest,
  type IRunUserHandover,
  UserHandoverAnswerActionEnum,
  UserHandoverAnswerSourceEnum,
  UserHandoverStateEnum,
} from "../studio-user-handover-types.js";
import type { IRunResult } from "../../types/run-result-storage-types.js";
import { SECRET_INPUT_REQUEST_KINDS } from "../input-request/input-request-constants.js";
import {
  USER_HANDOVER_ANSWER_CONFIRM_TIMEOUT_MS,
  USER_HANDOVER_ANSWER_TEXT_MAX_LENGTH,
  USER_HANDOVER_ANSWER_UNCONFIRMED_MESSAGE,
} from "./run-answer-constants.js";
import { waitForStudioConfirmationAsync } from "./run-answer-confirmation.js";
import { writeUserHandoverAnswerFileAsync } from "./run-answer-file.js";
import { resolveRunAnswerKeyAsync } from "./run-answer-key.js";
import type { IRunHandoverRespondResult, IUserHandoverAnswerFile } from "./run-answer-types.js";

const plainHandoverActions = new Set([
  UserHandoverAnswerActionEnum.Resume,
  UserHandoverAnswerActionEnum.Stop,
  UserHandoverAnswerActionEnum.Message,
]);

const actionsByInputRequestKind: Record<InputRequestKindEnum, Set<UserHandoverAnswerActionEnum>> = {
  [InputRequestKindEnum.Confirmation]: new Set([UserHandoverAnswerActionEnum.Resume, UserHandoverAnswerActionEnum.Stop]),
  [InputRequestKindEnum.Text]: new Set([UserHandoverAnswerActionEnum.Answer, UserHandoverAnswerActionEnum.Stop]),
  [InputRequestKindEnum.Account]: new Set([UserHandoverAnswerActionEnum.Stop]),
  [InputRequestKindEnum.PaymentCard]: new Set([UserHandoverAnswerActionEnum.Stop]),
  [InputRequestKindEnum.PaymentConfirmation]: new Set([UserHandoverAnswerActionEnum.Stop]),
};

const refuse = (message: string): IRunHandoverRespondResult => ({ isRefused: true, message: message });

function describeAllowedActions(inputRequest: IInputRequest | undefined): string {
  if (inputRequest === undefined) return "resume, stop or message";
  switch (inputRequest.kind) {
    case InputRequestKindEnum.Confirmation:
      return "resume (yes) or stop (no)";
    case InputRequestKindEnum.Text:
      return "answer with the person's value, or stop";
    default:
      return "stop only";
  }
}

/**
 * Refuse anything but stop for a waiting account, card or payment request: its values never pass through the chat.
 *
 * @returns The refusal, or null when the run does not wait on a secret request or the answer is a stop.
 */
function findSecretValueRefusal(params: {
  userHandover: IRunUserHandover | undefined;
  action: UserHandoverAnswerActionEnum;
}): IRunHandoverRespondResult | null {
  const { userHandover } = params;
  const inputRequest = userHandover?.state === UserHandoverStateEnum.Waiting ? userHandover.inputRequest : undefined;
  if (inputRequest === undefined || !SECRET_INPUT_REQUEST_KINDS.has(inputRequest.kind)) return null;
  if (params.action === UserHandoverAnswerActionEnum.Stop) return null;
  return refuse(
    `Step ${userHandover?.stepNumber} asks for ${inputRequest.kind}, whose values never pass through the chat: the person gives them in Muggle Works' secret entry, whose link muggle-local-run-wait shows. This tool takes only stop for it.`,
  );
}

/**
 * Check the answer's own shape: a message carries `message`, an answer carries `value`, nothing else carries either,
 * and the text is 1 to 1,000 characters.
 *
 * @returns The refusal, or null when the shape is valid.
 */
function findAnswerShapeRefusal(params: {
  action: UserHandoverAnswerActionEnum;
  message?: string;
  value?: string;
}): IRunHandoverRespondResult | null {
  const answerText = params.action === UserHandoverAnswerActionEnum.Message ? params.message : params.value;
  const strayText = params.action === UserHandoverAnswerActionEnum.Message ? params.value : params.message;
  const isTextBearing =
    params.action === UserHandoverAnswerActionEnum.Message || params.action === UserHandoverAnswerActionEnum.Answer;
  if (strayText !== undefined || (!isTextBearing && answerText !== undefined)) {
    return refuse(
      `Malformed answer: message goes only with action message, and value only with action answer.`,
    );
  }
  if (!isTextBearing) return null;
  if (answerText === undefined || answerText.trim() === "") {
    return refuse(`Action ${params.action} needs the person's words: an empty text is not an answer.`);
  }
  if (answerText.length > USER_HANDOVER_ANSWER_TEXT_MAX_LENGTH) {
    return refuse(
      `The text is ${answerText.length} characters; the most a run takes is ${USER_HANDOVER_ANSWER_TEXT_MAX_LENGTH}.`,
    );
  }
  return null;
}

/**
 * Find why a run cannot take an answer now.
 *
 * @returns The refusal, or null when the run waits on an answerable wait.
 */
function findRunWaitRefusal(params: {
  runId: string;
  runResult: IRunResult | undefined;
  action: UserHandoverAnswerActionEnum;
  formatOutcomeLine: (userHandover: IRunUserHandover) => string;
}): IRunHandoverRespondResult | null {
  const { runId, runResult } = params;
  if (runResult === undefined) return refuse(`No run ${runId} was launched from this machine's Muggle MCP.`);
  if (runResult.status !== "pending" && runResult.status !== "running") {
    return refuse(`Run ${runId} has ended (${runResult.status}); there is nothing to answer.`);
  }
  const userHandover = runResult.userHandover;
  if (userHandover === undefined) return refuse(`Run ${runId} is not waiting for the person.`);
  if (userHandover.state !== UserHandoverStateEnum.Waiting) {
    return refuse(
      `The handover at step ${userHandover.stepNumber} was already answered: ${params.formatOutcomeLine(userHandover)}.`,
    );
  }
  if (userHandover.handoverId === undefined) {
    return refuse("This Muggle Test runner cannot take answers from the chat; answer in the Muggle Test window.");
  }
  const allowedActions = userHandover.inputRequest
    ? actionsByInputRequestKind[userHandover.inputRequest.kind]
    : plainHandoverActions;
  if (!allowedActions.has(params.action)) {
    return refuse(
      `Step ${userHandover.stepNumber} takes ${describeAllowedActions(userHandover.inputRequest)}, not ${params.action}.`,
    );
  }
  return null;
}

/**
 * Answer a local run's wait with the person's answer from the coding agent's chat: resume, stop, a message, or a text
 * request's value. An account, card or payment request takes only stop; its values never pass through the chat. The
 * answer is written for Studio, any text sealed under the run's answer key, and the call waits a few seconds for
 * Studio to confirm it. The first answer wins, so Studio may report the window answered first.
 *
 * @param params.runId - The run that waits.
 * @param params.action - What the answer does.
 * @param params.message - The person's message, with action message.
 * @param params.value - The person's value, with action answer.
 * @param params.tempDir - The MCP temp dir.
 * @param params.formatOutcomeLine - Formats a handover's outcome for the person.
 * @param params.confirmTimeoutMs - How long to wait for Studio's confirmation; the tool's own limit when absent.
 * @returns The outcome line, or the refusal naming why.
 */
export async function respondToRunHandoverAsync(params: {
  runId: string;
  action: UserHandoverAnswerActionEnum;
  message?: string;
  value?: string;
  tempDir: string;
  formatOutcomeLine: (userHandover: IRunUserHandover) => string;
  confirmTimeoutMs?: number;
}): Promise<IRunHandoverRespondResult> {
  const runResult = getRunResultStorageService().getRunResult(params.runId);
  const secretValueRefusal = findSecretValueRefusal({ userHandover: runResult?.userHandover, action: params.action });
  if (secretValueRefusal) return secretValueRefusal;
  const shapeRefusal = findAnswerShapeRefusal(params);
  if (shapeRefusal) return shapeRefusal;
  const waitRefusal = findRunWaitRefusal({ ...params, runResult: runResult });
  if (waitRefusal) return waitRefusal;
  const userHandover = runResult?.userHandover as IRunUserHandover;
  const handoverId = userHandover.handoverId as string;

  const answerFile: IUserHandoverAnswerFile = { handoverId: handoverId, action: params.action };
  const answerText = params.action === UserHandoverAnswerActionEnum.Message ? params.message : params.value;
  if (answerText !== undefined) {
    const answerKey = await resolveRunAnswerKeyAsync(params.runId);
    if (answerKey === null) return refuse("This run takes text answers only from the session that launched it.");
    answerFile.sealedText = sealSecretValue(answerText, answerKey, handoverId);
  }
  await writeUserHandoverAnswerFileAsync({ tempDir: params.tempDir, runId: params.runId, answerFile: answerFile });

  const confirmedHandover = await waitForStudioConfirmationAsync({
    runId: params.runId,
    handoverId: handoverId,
    confirmTimeoutMs: params.confirmTimeoutMs ?? USER_HANDOVER_ANSWER_CONFIRM_TIMEOUT_MS,
  });
  if (confirmedHandover === null || confirmedHandover.handoverId !== handoverId) {
    return {
      isRefused: false,
      message: USER_HANDOVER_ANSWER_UNCONFIRMED_MESSAGE,
    };
  }
  const outcomeLine = params.formatOutcomeLine(confirmedHandover);
  return confirmedHandover.answeredFrom === UserHandoverAnswerSourceEnum.Window
    ? { isRefused: false, message: `Already answered in the Muggle Test window: ${outcomeLine}` }
    : { isRefused: false, message: outcomeLine };
}
