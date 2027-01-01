import { basename, extname } from "path";
import { NAME_SEPARATORS, MAX_NAME_ATTEMPTS } from "../approval/constants.js";
import { readApprovalRecord, resolveSlotBrain } from "../approval/slotFiles.js";
import type { ApprovalDeps } from "../approval/types.js";
import { openBrain, openBrainWorktree } from "../documents/openBrain.js";
import { readDocument } from "../documents/readDocuments.js";
import type { OpenBrain } from "../documents/types.js";
import { createDocument, replaceDocument } from "../documents/writeDocuments.js";
import { isWrittenBySlot, recordWrittenBySlot } from "../documents/writtenDocuments.js";
import { BrainSection } from "../map/types.js";
import { resolveBrain } from "../setting/resolveBrain.js";
import { BrainKind, BrainResolutionStatus, type BrainResolution } from "../setting/types.js";
import { MAX_ENTRY_NAME_LENGTH } from "./constants.js";
import { formatEntry, isMarkedImplemented, markImplemented, readDesignDecisions } from "./decisionText.js";
import { DecisionError } from "./errors.js";
import { proposeImplemented } from "./propose.js";
import { readProposals, updateProposal } from "./proposalStore.js";
import { DecisionProblem, ProposalKind, ProposalStage, type Proposal, type RecordedProposal, type RecordResult, type WrittenEntry } from "./types.js";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const resolveProposalBrain = (proposal: Proposal, deps: ApprovalDeps): BrainResolution =>
  resolveBrain({
    cwd: proposal.repositoryRoot,
    dataDir: deps.dataDir,
    ...(proposal.namedPlace === undefined ? {} : { namedPlace: proposal.namedPlace }),
    ...(deps.homeDirectory === undefined ? {} : { homeDirectory: deps.homeDirectory }),
  });

/** Opens the brain for writing: a folder as it is, a git brain through a worktree of it. */
function openForWriting(resolution: BrainResolution, worktreePath: string | undefined, deps: ApprovalDeps): OpenBrain {
  if (resolution.status === BrainResolutionStatus.Ready && resolution.brain.kind === BrainKind.Git) {
    if (worktreePath === undefined) throw new Error("This brain is a Git repository. Pass --worktree with a worktree of it.");
    return openBrainWorktree(resolution.brain, worktreePath, deps.dataDir);
  }
  const opened = openBrain(resolution, deps);
  if (opened.status !== BrainResolutionStatus.Ready) throw new Error(`The brain cannot be used now: ${opened.status}.`);
  if (worktreePath !== undefined) throw new Error("This brain is a folder, so --worktree does not apply.");
  return opened.brain;
}

/** Writes an entry once: its own file is recognized, and another document's name is never taken. */
function writeEntry(brain: OpenBrain, proposal: Proposal, text: string, date: string): WrittenEntry {
  const folder = brain.sections[BrainSection.Decisions];
  const nameSource = proposal.designPath ? basename(proposal.designPath, extname(proposal.designPath)) : proposal.title.toLowerCase();
  const name = nameSource.replace(NAME_SEPARATORS, "-").slice(0, MAX_ENTRY_NAME_LENGTH).replace(/^-+|-+$/g, "") || "decision";
  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const fileName = attempt === 1 ? `${name}.md` : `${name}-${attempt}.md`;
    const path = folder === "." ? fileName : `${folder}/${fileName}`;
    if (readDocument(brain, path)) {
      if (isWrittenBySlot(brain, path, proposal.id)) return { path: path, isNew: false };
      continue;
    }
    const entry = { title: proposal.title, text: text, date: date, ...(proposal.designPath ? { designPath: proposal.designPath } : {}) };
    createDocument(brain, path, formatEntry(entry, path, brain), proposal.id);
    return { path: path, isNew: true };
  }
  throw new Error(`${folder} already holds ${MAX_NAME_ATTEMPTS} documents named ${name}.`);
}

/** Marks the design implemented; returns false when it already is. */
function markDesign(brain: OpenBrain, proposal: Proposal, designPath: string, date: string): boolean {
  const design = readDocument(brain, designPath);
  if (!design) throw new Error(`${designPath} is not in the brain, so it was not marked implemented.`);
  if (isMarkedImplemented(design.text)) return false;
  // This change's own design came into a git brain through its design pull request.
  if (brain.connection.kind === BrainKind.Git) recordWrittenBySlot(brain, design.path, proposal.slotId);
  replaceDocument(brain, design, markImplemented(design.text, date), proposal.slotId);
  return true;
}

function write(proposal: Proposal, brain: OpenBrain, deps: ApprovalDeps): RecordedProposal {
  if (proposal.location !== undefined && proposal.location !== brain.connection.location) {
    return { title: proposal.title, writtenPaths: [], failure: `It was meant for ${proposal.location}, which is not the brain connected now.` };
  }
  const date = new Date(deps.nowMs()).toISOString().slice(0, 10);
  const { designPath } = proposal;
  const isGit = brain.connection.kind === BrainKind.Git;
  const writtenPaths: string[] = [];
  let entryPath: string | undefined;
  let failure: string | undefined;
  try {
    // What a git brain's design pull request merged is what was approved, not the slot's draft.
    const merged = isGit && designPath !== undefined ? readDocument(brain, designPath) : undefined;
    const text = merged ? readDesignDecisions(merged.text).text : proposal.text;
    if (text) {
      const entry = writeEntry(brain, proposal, text, date);
      entryPath = entry.path;
      if (entry.isNew) writtenPaths.push(entry.path);
    }
    if (designPath !== undefined && markDesign(brain, proposal, designPath, date)) writtenPaths.push(designPath);
  } catch (error) {
    failure = messageOf(error);
  }
  updateProposal(deps.dataDir, proposal.id, {
    ...(entryPath === undefined ? {} : { entryPath: entryPath }),
    ...(failure === undefined ? { stage: isGit ? ProposalStage.InPullRequest : ProposalStage.Recorded } : {}),
  });
  return { title: proposal.title, writtenPaths: writtenPaths, ...(failure === undefined ? {} : { failure: failure }) };
}

function recordAll(proposals: Proposal[], openTarget: () => OpenBrain, deps: ApprovalDeps): RecordResult {
  const unrecorded = proposals.filter((proposal) => proposal.stage !== ProposalStage.Recorded);
  const done = proposals.filter((proposal) => proposal.stage === ProposalStage.Recorded).map(({ title }) => ({ title: title, writtenPaths: [] }));
  if (unrecorded.length === 0) return { recorded: done };
  let brain: OpenBrain;
  try {
    brain = openTarget();
  } catch (error) {
    const failure = messageOf(error);
    return { recorded: [...done, ...unrecorded.map(({ title }) => ({ title: title, writtenPaths: [], failure: failure }))] };
  }
  return { recorded: [...done, ...unrecorded.map((proposal) => write(proposal, brain, deps))], location: brain.connection.location };
}

/**
 * Writes what the change's approved design owes the brain; through a worktree of a git brain, the change's proposals too,
 * because merging that pull request approves them. Whatever fails stays a proposal.
 */
export function recordSlot(slotPath: string, worktreePath: string | undefined, deps: ApprovalDeps): RecordResult {
  const implemented = proposeImplemented(slotPath, deps);
  const resolution = resolveSlotBrain(slotPath, deps);
  const isGit = "brain" in resolution && resolution.brain.kind === BrainKind.Git;
  const slotId = readApprovalRecord(slotPath)?.slotId;
  const proposed = isGit
    ? readProposals(deps.dataDir).filter((proposal) => proposal.kind === ProposalKind.Decision && proposal.slotId === slotId)
    : [];
  return recordAll([...(implemented ? [implemented] : []), ...proposed], () => openForWriting(resolution, worktreePath, deps), deps);
}

/**
 * Writes one proposal the user approved.
 * @throws {DecisionError} When there is no proposal with this id.
 */
export function recordApproved(id: string, worktreePath: string | undefined, deps: ApprovalDeps): RecordResult {
  const proposal = readProposals(deps.dataDir).find((candidate) => candidate.id === id);
  if (!proposal) throw new DecisionError(DecisionProblem.UnknownProposal, `There is no proposal ${id}. Run \`muggle brain propose --list\`.`);
  return recordAll([proposal], () => openForWriting(resolveProposalBrain(proposal, deps), worktreePath, deps), deps);
}

function isMerged(proposal: Proposal, deps: ApprovalDeps): boolean {
  const opened = openBrain(resolveProposalBrain(proposal, deps), deps);
  if (opened.status !== BrainResolutionStatus.Ready || opened.brain.connection.location !== proposal.location) return false;
  const { entryPath, designPath } = proposal;
  const isEntryThere = entryPath === undefined || readDocument(opened.brain, entryPath) !== undefined;
  const isMarked = designPath === undefined || isMarkedImplemented(readDocument(opened.brain, designPath)?.text ?? "");
  return isEntryThere && isMarked;
}

/** The proposals not in the brain yet. One sent in a pull request leaves once the brain's default branch holds it. */
export function listProposals(deps: ApprovalDeps): Proposal[] {
  return readProposals(deps.dataDir).filter((proposal) => {
    if (proposal.stage !== ProposalStage.InPullRequest) return proposal.stage === ProposalStage.Waiting;
    try {
      if (!isMerged(proposal, deps)) return true;
    } catch {
      return true;
    }
    updateProposal(deps.dataDir, proposal.id, { stage: ProposalStage.Recorded });
    return false;
  });
}
