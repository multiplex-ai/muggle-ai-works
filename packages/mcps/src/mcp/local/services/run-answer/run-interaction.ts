import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getLogger } from "../../../../shared/logger.js";
import type { ISecretEntryMetadata } from "../studio-user-handover-types.js";
import {
  RUN_ANSWER_KEY_ENV_NAME,
  SECRET_SUBMISSION_FILE_SUFFIX,
  USER_HANDOVER_SCREENSHOT_FILE_INFIX,
} from "./run-answer-constants.js";
import { buildUserHandoverAnswerFilePath } from "./run-answer-file.js";
import { forgetRunAnswerKey, issueRunAnswerKeyAsync } from "./run-answer-key.js";
import type { IRunInteraction } from "./run-answer-types.js";
import { buildRunSecretEntriesFilePath, writeRunSecretEntriesFileAsync } from "./run-secret-entries.js";
import { createSecretSubmissionListener } from "./secret-submission-listener.js";

/**
 * Prepare a run's launch for answers from the chat and input requests. An interactive run gets the switch, the
 * per-run answer key in Studio's environment, the safe's accounts and cards sealed for it, and the
 * listener that saves secrets entered in Studio. A replay whose script types a safe entry gets the key and the sealed
 * entries only. Any other run launches exactly as before.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The run being launched.
 * @param params.isInteractive - Whether the caller turned interactive mode on.
 * @param params.isTypingSafeEntries - Whether the script types fields of local safe entries.
 * @returns What the launch adds.
 */
export async function prepareRunInteractionAsync(params: {
  tempDir: string;
  runId: string;
  isInteractive: boolean;
  isTypingSafeEntries: boolean;
}): Promise<IRunInteraction> {
  if (!params.isInteractive && !params.isTypingSafeEntries) return { actionParams: {}, studioEnv: {} };
  const answerKey = await issueRunAnswerKeyAsync(params.runId);
  let savedSecretEntries: ISecretEntryMetadata[] = [];
  try {
    savedSecretEntries = await writeRunSecretEntriesFileAsync({ tempDir: params.tempDir, runId: params.runId, answerKey: answerKey });
  } catch (error) {
    getLogger().warn("The local safe's accounts and cards were not sealed for the run", {
      runId: params.runId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  const studioEnv = { [RUN_ANSWER_KEY_ENV_NAME]: answerKey.toString("base64") };
  if (!params.isInteractive) {
    return { actionParams: { savedSecretEntries: savedSecretEntries }, studioEnv: studioEnv };
  }
  return {
    actionParams: { interactive: true, savedSecretEntries: savedSecretEntries },
    studioEnv: studioEnv,
    secretSubmissionListener: createSecretSubmissionListener({
      tempDir: params.tempDir,
      runId: params.runId,
      answerKey: answerKey,
    }),
  };
}

/**
 * Remove what a settled run's answers and input requests left in the temp dir: the answer file, a secret submission,
 * the sealed entries, and the start-of-wait screenshots. Forgets the run's answer key.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The settled run.
 */
export async function cleanupRunInteractionAsync(params: { tempDir: string; runId: string }): Promise<void> {
  forgetRunAnswerKey(params.runId);
  const screenshotPrefix = `${params.runId}${USER_HANDOVER_SCREENSHOT_FILE_INFIX}`;
  const tempFileNames = await fs.readdir(params.tempDir).catch((): string[] => []);
  const leftoverPaths = [
    buildUserHandoverAnswerFilePath(params),
    path.join(params.tempDir, `${params.runId}${SECRET_SUBMISSION_FILE_SUFFIX}`),
    buildRunSecretEntriesFilePath(params),
    ...tempFileNames
      .filter((fileName) => fileName.startsWith(screenshotPrefix) && fileName.endsWith(".png"))
      .map((fileName) => path.join(params.tempDir, fileName)),
  ];
  await Promise.all(leftoverPaths.map((leftoverPath) => fs.rm(leftoverPath, { force: true }).catch(() => undefined)));
}
