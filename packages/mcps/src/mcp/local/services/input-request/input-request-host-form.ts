import { getLogger } from "../../../../shared/logger.js";
import {
  HostFormActionEnum,
  type HostFormRequester,
  type IHostFormReply,
  type IHostFormRequest,
} from "../../../../shared/types.js";
import { writeUserHandoverAnswerFileAsync } from "../run-answer/run-answer-file.js";
import { resolveRunAnswerKeyAsync } from "../run-answer/run-answer-key.js";
import type { IUserHandoverAnswerFile } from "../run-answer/run-answer-types.js";
import { sealSecretValue } from "../secret-safe/secret-safe-crypto.js";
import type { ISecretSafeKeyStore } from "../secret-safe/secret-safe-types.js";
import { InputRequestKindEnum, UserHandoverAnswerActionEnum } from "../studio-user-handover-types.js";
import {
  HOST_FORM_CONFIRMATION_CHOICE_SENTENCE,
  HOST_FORM_TEXT_FIELD_NAME,
  HOST_FORM_TEXT_FIELD_TITLE,
  INPUT_REQUEST_ANSWER_WINDOW_MS,
} from "./input-request-constants.js";
import type { IInputRequestView } from "./input-request-types.js";
import { isRunWaitingOn, watchInputRequestWaitEnd } from "./input-request-wait-watch.js";

/**
 * Build the host form for a confirmation (the prompt, the exact content and where it goes, accept or decline) or a
 * text request (the prompt, where the code was sent, and one field).
 *
 * @param view - The request's view.
 * @returns The form, without its abort signal.
 */
export function buildInputRequestHostForm(view: IInputRequestView): IHostFormRequest {
  if (view.kind === InputRequestKindEnum.Confirmation) {
    const detailLines = [
      view.content !== undefined ? `Content: ${view.content}` : "",
      view.destination !== undefined ? `Where: ${view.destination}` : "",
    ].filter(Boolean);
    return {
      message: [view.prompt, ...detailLines, HOST_FORM_CONFIRMATION_CHOICE_SENTENCE].join("\n\n"),
      textFields: {},
      timeoutMs: INPUT_REQUEST_ANSWER_WINDOW_MS,
    };
  }
  return {
    message: [view.prompt, view.destination !== undefined ? `Sent to: ${view.destination}` : ""].filter(Boolean).join("\n\n"),
    textFields: {
      [HOST_FORM_TEXT_FIELD_NAME]: {
        title: HOST_FORM_TEXT_FIELD_TITLE,
        description: view.destination !== undefined ? `What was sent to ${view.destination}` : view.prompt,
      },
    },
    timeoutMs: INPUT_REQUEST_ANSWER_WINDOW_MS,
  };
}

async function buildAnswerFileAsync(params: {
  runId: string;
  handoverId: string;
  kind: InputRequestKindEnum;
  hostFormReply: IHostFormReply;
  keyStore?: ISecretSafeKeyStore;
}): Promise<IUserHandoverAnswerFile | null> {
  const { handoverId, hostFormReply } = params;
  if (hostFormReply.action !== HostFormActionEnum.Accept) {
    return { handoverId: handoverId, action: UserHandoverAnswerActionEnum.Stop };
  }
  if (params.kind === InputRequestKindEnum.Confirmation) {
    return { handoverId: handoverId, action: UserHandoverAnswerActionEnum.Resume };
  }
  const answerText = hostFormReply.textValues[HOST_FORM_TEXT_FIELD_NAME] ?? "";
  if (answerText.trim() === "") return null;
  const answerKey = await resolveRunAnswerKeyAsync(params.runId, params.keyStore);
  if (answerKey === null) return null;
  return {
    handoverId: handoverId,
    action: UserHandoverAnswerActionEnum.Answer,
    sealedText: sealSecretValue(answerText, answerKey, handoverId),
  };
}

/**
 * Ask the calling host to show a confirmation or text request as its own form, then write the person's answer for
 * Studio: accept is a yes or the value (sealed under the run's answer key), decline or dismiss stops the run. The form
 * closes when the wait ends first.
 *
 * @param params.runId - The run that waits.
 * @param params.handoverId - The wait the answer names.
 * @param params.view - The request's view.
 * @param params.tempDir - The MCP temp dir.
 * @param params.requestHostForm - Shows the form in the calling host.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @returns The action written, or null when no answer came of the form (the host failed, the value was empty, the run
 * cannot be sealed for, or the wait ended), so the request falls back to the chat.
 */
export async function answerInputRequestInHostFormAsync(params: {
  runId: string;
  handoverId: string;
  view: IInputRequestView;
  tempDir: string;
  requestHostForm: HostFormRequester;
  keyStore?: ISecretSafeKeyStore;
}): Promise<UserHandoverAnswerActionEnum | null> {
  const formAbortController = new globalThis.AbortController();
  const stopWatching = watchInputRequestWaitEnd({
    runId: params.runId,
    handoverId: params.handoverId,
    onWaitEnded: () => formAbortController.abort(),
  });
  let hostFormReply: IHostFormReply;
  try {
    hostFormReply = await params.requestHostForm({
      ...buildInputRequestHostForm(params.view),
      abortSignal: formAbortController.signal,
    });
  } catch (error) {
    getLogger().warn("The host did not show an input request's form; the chat asks instead", {
      runId: params.runId,
      kind: params.view.kind,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  } finally {
    stopWatching();
  }
  if (!isRunWaitingOn({ runId: params.runId, handoverId: params.handoverId })) return null;
  const answerFile = await buildAnswerFileAsync({
    runId: params.runId,
    handoverId: params.handoverId,
    kind: params.view.kind,
    hostFormReply: hostFormReply,
    keyStore: params.keyStore,
  });
  if (answerFile === null) return null;
  await writeUserHandoverAnswerFileAsync({ tempDir: params.tempDir, runId: params.runId, answerFile: answerFile });
  return answerFile.action;
}
