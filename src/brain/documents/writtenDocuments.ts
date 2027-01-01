import { mkdirSync, readFileSync } from "fs";
import { join } from "path";
import { withFileLock } from "../../guardrails/store/fileLock.js";
import { writeJsonAtomically } from "../setting/writeJsonAtomically.js";
import { DOCUMENT_RECORD_LOCK_WAIT_MS, WRITTEN_DOCUMENTS_FILE_NAME } from "./constants.js";
import { hashText } from "./hash.js";
import type { OpenBrain } from "./types.js";

const documentKey = (brain: OpenBrain, path: string): string => hashText(`${brain.connection.location}\n${path}`);

function readRecord(filePath: string): Map<string, unknown> {
  try {
    const record: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    return new Map(Object.entries((record as Record<string, unknown> | null) ?? {}));
  } catch (error) {
    // A damaged record claims nothing, which only refuses writes.
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return new Map();
    throw error;
  }
}

/** Whether this slot wrote the document. */
export function isWrittenBySlot(brain: OpenBrain, path: string, slot: string): boolean {
  return readRecord(join(brain.dataDir, WRITTEN_DOCUMENTS_FILE_NAME)).get(documentKey(brain, path)) === slot;
}

/**
 * Records that this slot wrote a document, which lets it replace that document later.
 * @throws When the record cannot be written.
 */
export function recordWrittenBySlot(brain: OpenBrain, path: string, slot: string): void {
  mkdirSync(brain.dataDir, { recursive: true });
  const filePath = join(brain.dataDir, WRITTEN_DOCUMENTS_FILE_NAME);
  const isRecorded = withFileLock(`${filePath}.lock`, DOCUMENT_RECORD_LOCK_WAIT_MS, () => {
    writeJsonAtomically(filePath, Object.fromEntries(readRecord(filePath).set(documentKey(brain, path), slot)));
    return true;
  });
  if (!isRecorded) throw new Error(`${filePath} is being written by another process. Try again.`);
}
