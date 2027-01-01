import { join } from "path";
import { APPROVED_IN_BRAIN_VALUE, DESIGN_FILE_NAME, REJECTED_VALUE } from "./constants.js";
import { readDesignInBrain } from "./designInBrain.js";
import { ApprovalError } from "./errors.js";
import { withSlotLock } from "./slotLock.js";
import { readApprovalRecord, readDesignStage, writeDesignLine, writeSlotText } from "./slotFiles.js";
import { ApprovalMethod, ApprovalProblem, DesignStage, type ApprovalDeps, type ApproveResult } from "./types.js";

function requireWaiting(stage: DesignStage): void {
  if (stage === DesignStage.Unrecorded || stage === DesignStage.PendingInBrain) return;
  throw new ApprovalError(ApprovalProblem.NotWaiting, "This slot's design does not wait for approval in a brain. Nothing was changed.");
}

/**
 * Records the customer's approval and makes the document's text, with their edits, the slot's design.
 * @throws {ApprovalError} When there is no valid approval, or the design cannot be read back.
 */
export function approveDesign(slotPath: string, method: ApprovalMethod, deps: ApprovalDeps): ApproveResult {
  return withSlotLock(slotPath, () => {
    const stage = readDesignStage(slotPath);
    if (stage === DesignStage.ApprovedInBrain) return { wasAlreadyApproved: true };
    requireWaiting(stage);
    const filed = readApprovalRecord(slotPath)?.filed;
    if (!filed) throw new ApprovalError(ApprovalProblem.NotSubmitted, "This design is not in the brain yet. Submit it first.");
    const { document, hasValidTick } = readDesignInBrain(slotPath, filed, deps);
    if (method === ApprovalMethod.Tick && !hasValidTick) {
      throw new ApprovalError(
        ApprovalProblem.NoValidTick,
        "The document has no valid tick: its one approval box must be ticked, in a folder only the customer can edit.",
      );
    }
    if (document.body.trim() === "") throw new ApprovalError(ApprovalProblem.NoDesign, `${filed.path} is empty, so there is no design to approve.`);
    // The design first: a build must never start on a draft the customer changed.
    writeSlotText(join(slotPath, DESIGN_FILE_NAME), document.body);
    writeDesignLine(slotPath, `${APPROVED_IN_BRAIN_VALUE} (${method}) ${new Date(deps.nowMs()).toISOString()}`);
    return { wasAlreadyApproved: false };
  });
}

/**
 * Records that the customer rejected the design; the document stays as it is.
 * @throws {ApprovalError} When the design does not wait for approval in a brain.
 */
export function rejectDesign(slotPath: string, deps: ApprovalDeps): void {
  withSlotLock(slotPath, () => {
    const stage = readDesignStage(slotPath);
    if (stage !== DesignStage.Rejected) {
      requireWaiting(stage);
      writeDesignLine(slotPath, `${REJECTED_VALUE} — in the brain ${new Date(deps.nowMs()).toISOString()}`);
    }
    return {};
  });
}
