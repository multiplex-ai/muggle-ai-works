import * as fs from "node:fs/promises";
import * as path from "node:path";

import { OWNER_ONLY_FILE_MODE } from "../secret-safe/secret-safe-constants.js";

/** Studio reads the run's id from this name. */
export function buildIosJobFilePath(tempDir: string, runId: string): string {
  return path.join(tempDir, `${runId}_input.json`);
}

/** Studio writes a result under the second name, then renames it; one that dies between leaves that behind. */
export function listResultFilePaths(resultFilePath: string): string[] {
  return [resultFilePath, `${resultFilePath}.partial`];
}

/** Fails when the file exists, whose mode would otherwise stay as it was. */
export async function writePrivateJsonFile(filePath: string, data: unknown): Promise<void> {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), { mode: OWNER_ONLY_FILE_MODE, flag: "wx" });
}
