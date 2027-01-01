import { existsSync } from "fs";
import { join } from "path";
import { withFileLock } from "../../guardrails/store/fileLock.js";
import { APPROVAL_LOCK_WAIT_MS, APPROVAL_RECORD_FILE_NAME } from "./constants.js";
import { ApprovalError } from "./errors.js";
import { ApprovalProblem } from "./types.js";

/**
 * Runs one command at a time on a slot's design.
 * @throws {ApprovalError} When the slot does not exist or stays busy.
 */
export function withSlotLock<T extends object>(slotPath: string, run: () => T): T {
  if (!existsSync(slotPath)) throw new ApprovalError(ApprovalProblem.NoDesign, `There is no slot at ${slotPath}.`);
  const result = withFileLock(join(slotPath, `${APPROVAL_RECORD_FILE_NAME}.lock`), APPROVAL_LOCK_WAIT_MS, run);
  if (result === undefined) throw new ApprovalError(ApprovalProblem.Busy, "Another command is working on this design. Try again.");
  return result;
}
