import type { OpenBrain, OpenBrainDeps } from "../documents/types.js";

/** How the customer approved a design. */
export enum ApprovalMethod {
  Tick = "tick",
  Session = "session",
}

/** Why a design could not be submitted, approved or rejected. */
export enum ApprovalProblem {
  /** The slot has no design, or an empty one. */
  NoDesign = "no-design",
  NoWorkingTree = "no-working-tree",
  /** No brain is connected, or it is out of reach or unconfirmed. */
  BrainNotReady = "brain-not-ready",
  /** A git brain's design is approved by merging its pull request. */
  NotAFolder = "not-a-folder",
  NotSubmitted = "not-submitted",
  /** The connected brain is no longer the one the design was filed in. */
  BrainChanged = "brain-changed",
  DocumentMissing = "document-missing",
  /** Both the document and the slot's draft changed since the last submission. */
  BothEdited = "both-edited",
  NoValidTick = "no-valid-tick",
  /** The slot's design is settled, or waits on something other than a brain. */
  NotWaiting = "not-waiting",
  NoFreeName = "no-free-name",
  Busy = "busy",
}

/** What a slot remembers about the design it filed. */
export interface ApprovalRecord {
  /** Tells this slot from an earlier one of the same name; who wrote the document. */
  slotId: string;
  /** Absent until the design is filed. */
  filed?: FiledDesign;
}

/** Where a design was filed, and what it said. */
export interface FiledDesign {
  /** The brain's location. */
  location: string;
  path: string;
  /** Carried by the approval box, so a box from an earlier submission counts for nothing; absent without a box. */
  submissionId?: string;
  /** Hash of the text as filed, to tell whose edit is newer. */
  bodyHash: string;
}

/** One approval box found in a document. */
export interface ApprovalBox {
  submissionId: string;
  isTicked: boolean;
}

/** A document split into its text and its approval boxes. */
export interface ApprovalDocument {
  body: string;
  boxes: ApprovalBox[];
}

/** What a slot's `Design:` line says. */
export enum DesignStage {
  /** No line yet. */
  Unrecorded = "unrecorded",
  PendingInBrain = "pending-in-brain",
  ApprovedInBrain = "approved-in-brain",
  Rejected = "rejected",
  Other = "other",
}

/** What submitting did. */
export interface SubmitResult {
  /** Absolute, to tell the user where to look. */
  documentPath: string;
  path: string;
  /** False in a folder others can edit, where only the user's word in a session approves. */
  hasApprovalBox: boolean;
}

/** What approving did. */
export interface ApproveResult {
  /** True when it had been approved before, and nothing was written. */
  wasAlreadyApproved: boolean;
}

/** Where a waiting design stands now. */
export enum ApprovalState {
  /** Filed, and not ticked. */
  Waiting = "waiting",
  Ticked = "ticked",
  /** Not filed yet, and its brain cannot be used. */
  BrainAway = "brain-away",
  /** Not filed yet, and its brain can be used. */
  BrainBack = "brain-back",
  /** Nothing to wait for: approved, rejected, or the slot is gone. */
  Settled = "settled",
}

/** How a wait ended. */
export enum WaitOutcome {
  Ticked = "ticked",
  BrainBack = "brain-back",
  Expired = "expired",
  /** The design was settled another way meanwhile, so nothing is left to do. */
  Settled = "settled",
}

/** A filed design as its document is now. */
export interface DesignInBrain {
  brain: OpenBrain;
  document: ApprovalDocument;
  /** Whether its one box is this submission's, is ticked, and stands where only the customer can edit. */
  hasValidTick: boolean;
}

/** The edges approval acts through. */
export interface ApprovalDeps extends OpenBrainDeps {
  nowMs: () => number;
  homeDirectory?: string;
}

/** The edges waiting acts through. */
export interface WaitDeps extends ApprovalDeps {
  sleep: (durationMs: number) => Promise<unknown>;
  /** Longest wait in milliseconds; zero never ends. */
  lifetimeMs: number;
}
