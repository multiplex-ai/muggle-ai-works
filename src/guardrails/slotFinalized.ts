import { join } from "path";
import { RESULT_FILE_NAME } from "../pr-watch/constants.js";
import { readSlotText } from "../pr-watch/slotFiles.js";
import { RESULT_FINAL_STATE_LINE, TERMINAL_SLOT_PR_STATES } from "./constants.js";

/**
 * Whether a slot's `result.md` records its PR merged or closed. A `result.md` seeded when the PR opened, with no
 * `**Final state:**` line or a non-terminal one, leaves the slot live; a missing or unreadable file does too.
 */
export function isSlotFinalized(slotPath: string): boolean {
  const finalStateMatch = RESULT_FINAL_STATE_LINE.exec(readSlotText(join(slotPath, RESULT_FILE_NAME)));
  if (!finalStateMatch) return false;
  return (TERMINAL_SLOT_PR_STATES as readonly string[]).includes(finalStateMatch[1].toLowerCase());
}
