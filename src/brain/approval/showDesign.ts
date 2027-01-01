import { join } from "path";
import { versionOf } from "./approvalBox.js";
import { readDesignInBrain } from "./designInBrain.js";
import { ApprovalError } from "./errors.js";
import { readApprovalRecord } from "./slotFiles.js";
import { ApprovalProblem, type ApprovalDeps, type ShownDesign } from "./types.js";

/**
 * Reads a filed design as it is now, with the version that approves exactly this text. It changes neither the brain nor the slot.
 * @throws {ApprovalError} When the design is not filed, or cannot be read back.
 */
export function showDesign(slotPath: string, deps: ApprovalDeps): ShownDesign {
  const filed = readApprovalRecord(slotPath)?.filed;
  if (!filed) throw new ApprovalError(ApprovalProblem.NotSubmitted, "This design is not in the brain yet. Submit it first.");
  const { body } = readDesignInBrain(slotPath, filed, deps).document;
  const version = versionOf(body);
  return {
    documentPath: join(filed.location, ...filed.path.split("/")),
    text: body,
    version: version,
    isChangedSinceFiled: filed.hasUnseenEdits === true || version !== filed.bodyHash,
  };
}
