import { getLogger } from "../../../../shared/logger.js";
import {
  type IStudioUserHandoverEvent,
  type StudioUserHandoverListener,
  UserHandoverAnswerActionEnum,
  UserHandoverStateEnum,
} from "../studio-user-handover-types.js";
import { writeUserHandoverAnswerFileAsync } from "./run-answer-file.js";
import { saveSubmittedSecretEntryAsync } from "./run-secret-entries.js";

/**
 * Build the launching process's listener that saves what the person entered in a Studio secret panel: on Studio's
 * `submitted` line it saves the values to the local safe and answers the wait with the entry's metadata, or stops the
 * run when the save fails. Values never reach the log or the coding agent.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The run.
 * @param params.answerKey - The run's answer key.
 * @returns The listener.
 */
export function createSecretSubmissionListener(params: {
  tempDir: string;
  runId: string;
  answerKey: Buffer;
}): StudioUserHandoverListener {
  return (handoverEvent: IStudioUserHandoverEvent) => {
    const handoverId = handoverEvent.handoverId;
    if (handoverEvent.state !== UserHandoverStateEnum.Submitted || handoverId === undefined) return;
    void saveSubmittedSecretEntryAsync({ ...params, handoverId: handoverId })
      .then((secretEntry) =>
        writeUserHandoverAnswerFileAsync({
          tempDir: params.tempDir,
          runId: params.runId,
          answerFile: { handoverId: handoverId, action: UserHandoverAnswerActionEnum.Answer, secretEntry: secretEntry },
        }),
      )
      .catch(async (error: unknown) => {
        getLogger().warn("A secret entered in Studio was not saved to the local safe; the run stops", {
          runId: params.runId,
          error: error instanceof Error ? error.message : String(error),
        });
        await writeUserHandoverAnswerFileAsync({
          tempDir: params.tempDir,
          runId: params.runId,
          answerFile: { handoverId: handoverId, action: UserHandoverAnswerActionEnum.Stop },
        });
      });
  };
}
