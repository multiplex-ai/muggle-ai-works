import { randomUUID } from "crypto";
import { basename, join } from "path";
import { parseApprovalDocument } from "../approval/approvalBox.js";
import { DESIGN_FILE_NAME } from "../approval/constants.js";
import { readApprovalRecord, readDesignStage, readDesignValue, readSlotPlace, resolveSlotBrain, writeApprovalRecord } from "../approval/slotFiles.js";
import { DesignStage, type ApprovalDeps } from "../approval/types.js";
import { refuseSecrets } from "../documents/secretText.js";
import { SLOT_STATE_FILE_NAME } from "../../guardrails/constants.js";
import { readSlotText } from "../../pr-watch/slotFiles.js";
import { normalizeBrainPath } from "../map/brainPath.js";
import { findMainWorkingTreeRoot } from "../setting/repositoryKey.js";
import { BrainResolutionStatus } from "../setting/types.js";
import { BRAIN_DESIGN_LINE, GIT_BRAIN_LINE, MERGED_DESIGN_VALUE } from "./constants.js";
import { readDesignDecisions } from "./decisionText.js";
import { DecisionError } from "./errors.js";
import { updateProposals } from "./proposalStore.js";
import { DecisionProblem, ProposalKind, ProposalStage, type ApprovedDesign, type Proposal } from "./types.js";

/** The slot's lasting id, given to it now if it never submitted a design. */
function ensureSlotId(slotPath: string): string {
  const record = readApprovalRecord(slotPath);
  if (record) return record.slotId;
  const slotId = randomUUID();
  writeApprovalRecord(slotPath, { slotId: slotId });
  return slotId;
}

function describeSlot(slotPath: string, deps: ApprovalDeps): Pick<Proposal, "slotId" | "slotName" | "repositoryRoot" | "namedPlace" | "location"> {
  const { workingTree, namedPlace } = readSlotPlace(slotPath);
  const resolution = resolveSlotBrain(slotPath, deps);
  if (resolution.status === BrainResolutionStatus.None) {
    throw new DecisionError(DecisionProblem.NoBrain, "No brain is connected here, so there is nowhere to propose this for.");
  }
  return {
    slotId: ensureSlotId(slotPath),
    slotName: basename(slotPath),
    repositoryRoot: findMainWorkingTreeRoot(workingTree) ?? workingTree,
    ...(namedPlace === undefined ? {} : { namedPlace: namedPlace }),
    ...("brain" in resolution ? { location: resolution.brain.location } : {}),
  };
}

/**
 * The design the user approved in the brain; undefined when this change had none there.
 * @throws {DecisionError} When it was merged into a git brain at a path the slot does not name.
 */
function readApprovedDesign(slotPath: string): ApprovedDesign | undefined {
  const text = parseApprovalDocument(readSlotText(join(slotPath, DESIGN_FILE_NAME))).body;
  if (readDesignStage(slotPath) === DesignStage.ApprovedInBrain) {
    const filed = readApprovalRecord(slotPath)?.filed;
    return filed && { path: filed.path, location: filed.location, text: text };
  }
  if (!MERGED_DESIGN_VALUE.test(readDesignValue(slotPath) ?? "")) return undefined;
  const stateText = readSlotText(join(slotPath, SLOT_STATE_FILE_NAME));
  const path = normalizeBrainPath(BRAIN_DESIGN_LINE.exec(stateText)?.[1] ?? "");
  if (path !== undefined) return { path: path, text: text };
  if (!GIT_BRAIN_LINE.test(stateText)) return undefined;
  throw new DecisionError(
    DecisionProblem.NoDesignPath,
    "The design was merged into the brain, but the slot's state.md has no `Brain design: <path>` line saying where. Add it and try again.",
  );
}

/**
 * Saves one decision for the user to approve; nothing reaches the brain. The same decision is saved once.
 * @throws {DecisionError} When there is no text, or no brain to propose it for.
 * @throws When the text looks like it holds a key or password.
 */
export function proposeDecision(slotPath: string, writtenTitle: string, text: string, deps: ApprovalDeps): Proposal {
  const title = writtenTitle.replace(/\s+/g, " ").trim();
  if (!title || !text.trim()) throw new DecisionError(DecisionProblem.NothingToPropose, "A proposal needs a title and a text.");
  refuseSecrets(`${title}\n${text}`);
  const slot = describeSlot(slotPath, deps);
  return updateProposals(deps.dataDir, (proposals) => {
    const known = proposals.find((proposal) => proposal.slotId === slot.slotId && proposal.title === title && proposal.text === text);
    if (known) return known;
    const proposal: Proposal = { id: `p-${randomUUID().slice(0, 8)}`, kind: ProposalKind.Decision, stage: ProposalStage.Waiting, title: title, text: text, ...slot };
    proposals.push(proposal);
    return proposal;
  });
}

/**
 * Saves what the approved design still owes the brain: its implemented mark and its decisions. The brain may be out of reach.
 * @returns undefined when this change had no design approved in the brain.
 */
export function proposeImplemented(slotPath: string, deps: ApprovalDeps): Proposal | undefined {
  const design = readApprovedDesign(slotPath);
  if (!design) return undefined;
  const slot = describeSlot(slotPath, deps);
  const { title, text } = readDesignDecisions(design.text);
  const id = `d-${slot.slotId.slice(0, 8)}`;
  return updateProposals(deps.dataDir, (proposals) => {
    const known = proposals.find((proposal) => proposal.id === id);
    if (known) return known;
    const proposal: Proposal = {
      id: id,
      kind: ProposalKind.Implemented,
      stage: ProposalStage.Waiting,
      title: title ?? slot.slotName,
      text: text,
      ...slot,
      ...(design.location === undefined ? {} : { location: design.location }),
      designPath: design.path,
    };
    proposals.push(proposal);
    return proposal;
  });
}
