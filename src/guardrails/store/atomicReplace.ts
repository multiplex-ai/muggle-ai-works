import { renameSync, rmSync } from "fs";
import {
  ATOMIC_REPLACE_POLL_INTERVAL_MS,
  ATOMIC_REPLACE_RETRY_WINDOW_MS,
  HELD_FILE_ERROR_CODES,
} from "./constants.js";
import { pauseThread } from "./pause.js";
import { HeldFileReplaceError } from "./types.js";

const isHeldFileRefusal = (error: unknown): boolean =>
  process.platform === "win32" && HELD_FILE_ERROR_CODES.has((error as NodeJS.ErrnoException).code ?? "");

/**
 * Move `stagingPath` over `targetPath`, the commit step of an atomic write.
 *
 * Windows refuses to replace a file another process holds without delete sharing, which Defender and the search
 * indexer do to a freshly written file. On win32 that refusal is retried until `ATOMIC_REPLACE_RETRY_WINDOW_MS`
 * passes. On POSIX a rename replaces an open file, so any failure there is real and thrown at once.
 *
 * @throws {HeldFileReplaceError} The target stayed held for the whole window; the staging file is removed.
 * @throws The rename's own error for any other failure.
 */
export function replaceFileSync(stagingPath: string, targetPath: string): void {
  const deadline = Date.now() + ATOMIC_REPLACE_RETRY_WINDOW_MS;
  for (;;) {
    try {
      renameSync(stagingPath, targetPath);
      return;
    } catch (error) {
      if (!isHeldFileRefusal(error)) throw error;
      if (Date.now() >= deadline) {
        rmSync(stagingPath, { force: true });
        throw new HeldFileReplaceError(targetPath, error);
      }
      pauseThread(ATOMIC_REPLACE_POLL_INTERVAL_MS);
    }
  }
}
