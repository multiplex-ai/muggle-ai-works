import { randomUUID } from "crypto";
import { mkdirSync, rmSync, writeFileSync } from "fs";
import { dirname } from "path";
import { replaceFileSync } from "../../guardrails/store/atomicReplace.js";

/** Replaces a JSON file in one step, readable by this user only. */
export function writeJsonAtomically(filePath: string, contents: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const stagingPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    writeFileSync(stagingPath, `${JSON.stringify(contents, null, 2)}\n`, { mode: 0o600 });
    replaceFileSync(stagingPath, filePath);
  } catch (error) {
    rmSync(stagingPath, { force: true });
    throw error;
  }
}
