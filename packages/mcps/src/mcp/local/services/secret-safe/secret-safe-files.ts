import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";

import { getDataDir } from "../../../../shared/data-dir.js";
import {
  OWNER_ONLY_DIR_MODE,
  OWNER_ONLY_FILE_MODE,
  SECRET_SAFE_DIR_NAME,
  SECRET_SAFE_INDEX_FILE_NAME,
} from "./secret-safe-constants.js";

/**
 * Directory holding the local safe.
 * @returns `~/.muggle-ai/safe`.
 */
export function getSecretSafeDir(): string {
  return path.join(getDataDir(), SECRET_SAFE_DIR_NAME);
}

/**
 * Path of the safe's index file.
 * @returns `~/.muggle-ai/safe/index.json`.
 */
export function getSecretSafeIndexPath(): string {
  return path.join(getSecretSafeDir(), SECRET_SAFE_INDEX_FILE_NAME);
}

/**
 * Write a file owner-only through a temp file and a rename, so a reader never sees a partial file.
 * @param filePath - Destination path.
 * @param fileContents - Text to write.
 */
export function writeOwnerOnlyFileAtomically(filePath: string, fileContents: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: OWNER_ONLY_DIR_MODE });
  const tempPath = `${filePath}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  fs.writeFileSync(tempPath, fileContents, { encoding: "utf8", mode: OWNER_ONLY_FILE_MODE });
  fs.renameSync(tempPath, filePath);
}
