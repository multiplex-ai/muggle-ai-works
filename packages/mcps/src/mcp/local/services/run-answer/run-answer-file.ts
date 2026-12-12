import * as fs from "node:fs/promises";
import * as path from "node:path";

import { OWNER_ONLY_FILE_MODE } from "../secret-safe/secret-safe-constants.js";
import { USER_HANDOVER_ANSWER_FILE_SUFFIX } from "./run-answer-constants.js";
import type { IUserHandoverAnswerFile } from "./run-answer-types.js";

/**
 * Path of the file Studio reads an answer to the run's wait from.
 *
 * @returns `<tempDir>/<runId>_handover_answer`
 */
export function buildUserHandoverAnswerFilePath(params: { tempDir: string; runId: string }): string {
  return path.join(params.tempDir, `${params.runId}${USER_HANDOVER_ANSWER_FILE_SUFFIX}`);
}

/**
 * Write an answer to the run's wait for Studio to apply: atomically, so Studio never reads half a file, and readable
 * by this user only. Text in it is already sealed.
 *
 * @param params.tempDir - The MCP temp dir.
 * @param params.runId - The run to answer.
 * @param params.answerFile - The answer, naming the wait it answers.
 */
export async function writeUserHandoverAnswerFileAsync(params: {
  tempDir: string;
  runId: string;
  answerFile: IUserHandoverAnswerFile;
}): Promise<void> {
  const answerFilePath = buildUserHandoverAnswerFilePath(params);
  const pendingFilePath = `${answerFilePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(pendingFilePath, JSON.stringify(params.answerFile), { mode: OWNER_ONLY_FILE_MODE });
  await fs.rename(pendingFilePath, answerFilePath);
}
