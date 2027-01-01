import { openBrain } from "../documents/openBrain.js";
import { readDocument } from "../documents/readDocuments.js";
import type { OpenBrain } from "../documents/types.js";
import { BrainEditors, BrainKind, BrainResolutionStatus } from "../setting/types.js";
import { parseApprovalDocument } from "./approvalBox.js";
import { ApprovalError } from "./errors.js";
import { resolveSlotBrain } from "./slotFiles.js";
import { ApprovalProblem, type ApprovalDeps, type DesignInBrain, type FiledDesign } from "./types.js";

/**
 * Opens the slot's folder brain.
 * @throws {ApprovalError} When it is a git brain, or cannot be used now.
 */
export function openSlotFolder(slotPath: string, deps: ApprovalDeps): OpenBrain {
  const resolution = resolveSlotBrain(slotPath, deps);
  if (resolution.status === BrainResolutionStatus.Ready && resolution.brain.kind === BrainKind.Git) {
    throw new ApprovalError(ApprovalProblem.NotAFolder, "This brain is a Git repository, where a design is approved by merging its pull request.");
  }
  const opened = openBrain(resolution, deps);
  if (opened.status === BrainResolutionStatus.Ready) return opened.brain;
  throw new ApprovalError(ApprovalProblem.BrainNotReady, `The brain cannot be used now: ${opened.status}. The draft stays in the slot.`);
}

/**
 * Reads a filed design back, as the customer may have edited it.
 * @throws {ApprovalError} When its brain is not the connected one, or the document is gone.
 */
export function readDesignInBrain(slotPath: string, filed: FiledDesign, deps: ApprovalDeps): DesignInBrain {
  const brain = openSlotFolder(slotPath, deps);
  if (brain.connection.location !== filed.location) {
    throw new ApprovalError(ApprovalProblem.BrainChanged, "Another brain is connected than the one the design was filed in. Submit the design again.");
  }
  const stored = readDocument(brain, filed.path);
  if (!stored) throw new ApprovalError(ApprovalProblem.DocumentMissing, `${filed.path} is no longer in the brain. Submit the design again.`);
  const document = parseApprovalDocument(stored.text);
  const [box, ...otherBoxes] = document.boxes;
  return {
    brain: brain,
    document: document,
    hasValidTick:
      brain.connection.editors === BrainEditors.OnlyMe &&
      box !== undefined &&
      otherBoxes.length === 0 &&
      box.isTicked &&
      box.submissionId === filed.submissionId,
  };
}
