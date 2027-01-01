/** What a proposal would write. */
export enum ProposalKind {
  /** One decision, from a review comment or from a difference between the design and what was built. */
  Decision = "decision",
  /** A design's implemented mark, and the decisions approved with it. */
  Implemented = "implemented",
}

/** How far a proposal has come. */
export enum ProposalStage {
  Waiting = "waiting",
  /** Written in a worktree of a git brain; its pull request decides. */
  InPullRequest = "in-pull-request",
  Recorded = "recorded",
}

/** Why a proposal could not be saved. */
export enum DecisionProblem {
  NoBrain = "no-brain",
  NothingToPropose = "nothing-to-propose",
  /** The saved proposals cannot be read, and writing would lose them. */
  StoreUnreadable = "store-unreadable",
  Busy = "busy",
  UnknownProposal = "unknown-proposal",
  /** A design was merged into a git brain, but the slot does not say where. */
  NoDesignPath = "no-design-path",
}

/** Something to write to the brain once approved, kept outside the slot. */
export interface Proposal {
  id: string;
  kind: ProposalKind;
  stage: ProposalStage;
  /** One line. */
  title: string;
  /** The entry's text; empty when a design carries no decisions. */
  text: string;
  slotId: string;
  slotName: string;
  /** A working tree of the change's repository that outlives the change, from which the brain is looked up. */
  repositoryRoot: string;
  /** The brain's location as the slot recorded it. */
  namedPlace?: string;
  /** The brain it is meant for; absent when that was not known. */
  location?: string;
  /** The design's path in the brain. */
  designPath?: string;
  /** Where the entry was written. */
  entryPath?: string;
}

/** What a change's approved design owes the brain. */
export interface ApprovedDesign {
  /** Its path in the brain. */
  path: string;
  /** The brain it was filed in; absent for a git brain, which the slot's lookup names. */
  location?: string;
  text: string;
}

/** A design's title and the decisions it holds. */
export interface DesignDecisions {
  title?: string;
  /** Empty when the design has no decisions section. */
  text: string;
}

/** One entry as written, or found written already. */
export interface WrittenEntry {
  path: string;
  isNew: boolean;
}

/** What one proposal changed in the brain. */
export interface RecordedProposal {
  title: string;
  /** Documents written now; empty when everything was there already. */
  writtenPaths: string[];
  /** Why part of it was not written. */
  failure?: string;
}

/** What recording did. */
export interface RecordResult {
  recorded: RecordedProposal[];
  /** The brain's location, for telling the user; absent when it was not opened. */
  location?: string;
}
