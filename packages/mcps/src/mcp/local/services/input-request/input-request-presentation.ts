import { getLogger } from "../../../../shared/logger.js";
import type { HostFormRequester } from "../../../../shared/types.js";
import { getRunResultStorageService } from "../run-result-storage-service.js";
import {
  USER_HANDOVER_ANSWER_CONFIRM_TIMEOUT_MS,
  USER_HANDOVER_ANSWER_UNCONFIRMED_MESSAGE,
} from "../run-answer/run-answer-constants.js";
import { waitForStudioConfirmationAsync } from "../run-answer/run-answer-confirmation.js";
import { listSecretEntryMetadata } from "../run-answer/run-secret-entries.js";
import type { ISecretSafeKeyStore } from "../secret-safe/secret-safe-types.js";
import type { IRunUserHandover, ISecretEntryMetadata } from "../studio-user-handover-types.js";
import { SECRET_INPUT_REQUEST_KINDS } from "./input-request-constants.js";
import { answerInputRequestInHostFormAsync } from "./input-request-host-form.js";
import { openInputRequestSecretEntryAsync } from "./input-request-secret-entry.js";
import { InputRequestAnswerWayEnum, type IInputRequestPresentation } from "./input-request-types.js";
import { buildInputRequestView } from "./input-request-view.js";
import { isRunWaitingOn } from "./input-request-wait-watch.js";

function readSavedSecretEntries(runId: string): ISecretEntryMetadata[] {
  try {
    return listSecretEntryMetadata();
  } catch (error) {
    getLogger().warn("The local safe's accounts and cards could not be listed for an input request", {
      runId: runId,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

/**
 * Decide how the person answers a run's waiting input request, and start it. An account, payment card or payment
 * confirmation opens Works' local secret entry page. A confirmation or text request goes to the calling host's form
 * when the host can show one, Works writes the answer and waits for Studio to confirm it; otherwise, or when the form
 * brought no answer, the coding agent asks in its chat.
 *
 * @param params.runId - The run that waits.
 * @param params.userHandover - The waiting record; it carries the input request and the wait's identity.
 * @param params.tempDir - The MCP temp dir.
 * @param params.requestHostForm - Shows a form in the calling host; absent when the host cannot.
 * @param params.formatOutcomeLine - Formats a wait's outcome for the person.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @param params.confirmTimeoutMs - How long to wait for Studio's confirmation of a host form's answer.
 * @returns How the request is answered, with its view.
 * @throws Error when the wait is not an input request.
 */
export async function presentInputRequestAsync(params: {
  runId: string;
  userHandover: IRunUserHandover;
  tempDir: string;
  requestHostForm?: HostFormRequester;
  formatOutcomeLine: (userHandover: IRunUserHandover) => string;
  keyStore?: ISecretSafeKeyStore;
  confirmTimeoutMs?: number;
}): Promise<IInputRequestPresentation> {
  const view = buildInputRequestView({ userHandover: params.userHandover, savedEntries: readSavedSecretEntries(params.runId) });
  const handoverId = params.userHandover.handoverId;
  if (handoverId === undefined) return { answerWay: InputRequestAnswerWayEnum.Chat, view: view };

  if (SECRET_INPUT_REQUEST_KINDS.has(view.kind)) {
    try {
      const secretEntryPage = await openInputRequestSecretEntryAsync({
        runId: params.runId,
        handoverId: handoverId,
        view: view,
        tempDir: params.tempDir,
        keyStore: params.keyStore,
      });
      return { answerWay: InputRequestAnswerWayEnum.SecretEntry, view: view, ...secretEntryPage };
    } catch (error) {
      return {
        answerWay: InputRequestAnswerWayEnum.SecretEntry,
        view: view,
        failureMessage: error instanceof Error ? error.message : String(error),
      };
    }
  }

  if (params.requestHostForm === undefined) return { answerWay: InputRequestAnswerWayEnum.Chat, view: view };
  const writtenAction = await answerInputRequestInHostFormAsync({
    runId: params.runId,
    handoverId: handoverId,
    view: view,
    tempDir: params.tempDir,
    requestHostForm: params.requestHostForm,
    keyStore: params.keyStore,
  });
  if (writtenAction === null) {
    if (isRunWaitingOn({ runId: params.runId, handoverId: handoverId })) {
      return { answerWay: InputRequestAnswerWayEnum.Chat, view: view };
    }
    const latestHandover = getRunResultStorageService().getRunResult(params.runId)?.userHandover;
    return {
      answerWay: InputRequestAnswerWayEnum.HostForm,
      view: view,
      outcomeLine: latestHandover ? params.formatOutcomeLine(latestHandover) : "",
    };
  }
  const confirmedHandover = await waitForStudioConfirmationAsync({
    runId: params.runId,
    handoverId: handoverId,
    confirmTimeoutMs: params.confirmTimeoutMs ?? USER_HANDOVER_ANSWER_CONFIRM_TIMEOUT_MS,
  });
  return {
    answerWay: InputRequestAnswerWayEnum.HostForm,
    view: view,
    outcomeLine:
      confirmedHandover !== null && confirmedHandover.handoverId === handoverId
        ? params.formatOutcomeLine(confirmedHandover)
        : USER_HANDOVER_ANSWER_UNCONFIRMED_MESSAGE,
  };
}
