import * as fs from "node:fs/promises";
import * as path from "node:path";

import { getLogger } from "../../../../shared/logger.js";
import type { ISecretEntryMetadata } from "../studio-user-handover-types.js";
import { RUN_ANSWER_KEY_ENV_NAME, USER_HANDOVER_SCREENSHOT_FILE_INFIX } from "./run-answer-constants.js";
import { buildUserHandoverAnswerFilePath } from "./run-answer-file.js";
import { forgetRunAnswerKey, issueRunAnswerKeyAsync } from "./run-answer-key.js";
import type { IRunInteraction, IRunInteractionActionParams } from "./run-answer-types.js";
import {
  buildRunSecretEntriesFilePath,
  listSecretEntryMetadata,
  writeRunSecretEntriesFileAsync,
} from "./run-secret-entries.js";

/**
 * Prepare a run's launch for answers and input requests. Only a run whose caller explicitly turned interactive mode
 * on gets the switch and secret input requests; a shown window alone adds nothing, so such a run never asks the person
 * for anything. An interactive run, and a run that may type the safe's saved entries while the safe holds any, get the
 * per-run answer key in Studio's environment and the safe's accounts and cards sealed for it. Any other run launches
 * exactly as before, without touching the safe's key store.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The run being launched.
 * @param params.isInteractive - Whether the caller explicitly turned interactive mode on.
 * @param params.canTypeSafeEntries - Whether the run may type fields of the local safe's accounts and cards.
 * @returns What the launch adds.
 */
export async function prepareRunInteractionAsync(params: {
  tempDir: string;
  runId: string;
  isInteractive: boolean;
  canTypeSafeEntries: boolean;
}): Promise<IRunInteraction> {
  const isSealingSafeEntries = params.canTypeSafeEntries && listSecretEntryMetadata().length > 0;
  if (!params.isInteractive && !isSealingSafeEntries) return { actionParams: {}, studioEnv: {} };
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
  const actionParams: IRunInteractionActionParams = {
    ...(params.isInteractive ? { interactive: true, secretInputRequests: true } : {}),
    savedSecretEntries: savedSecretEntries,
  };
  return { actionParams: actionParams, studioEnv: studioEnv };
}

/**
 * Remove what a settled run's answers and input requests left in the temp dir: the answer file, the sealed entries,
 * and the start-of-wait screenshots. Forgets the run's answer key.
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
    buildRunSecretEntriesFilePath(params),
    ...tempFileNames
      .filter((fileName) => fileName.startsWith(screenshotPrefix) && fileName.endsWith(".png"))
      .map((fileName) => path.join(params.tempDir, fileName)),
  ];
  await Promise.all(leftoverPaths.map((leftoverPath) => fs.rm(leftoverPath, { force: true }).catch(() => undefined)));
}
