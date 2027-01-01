import type { BrainMap, KnowledgeBaseOutline } from "../map/types.js";
import type { BrainConnection, BrainEditors, BrainLocation, BrainResolution } from "../setting/types.js";
import type { VisibilityDeps } from "../visibility/types.js";

/** The answers to where project knowledge is kept. */
export enum SetupChoice {
  Folder = "folder",
  GitRepository = "git-repository",
  CreateOne = "create-one",
  NotNow = "not-now",
}

/** Where a suggested place was found. */
export enum EvidenceSource {
  RepositoryInstructions = "repository-instructions",
  EarlierDesigns = "earlier-designs",
  RepositoryDocs = "repository-docs",
}

/** A place the user's knowledge may already be, and the brain choosing it would connect. */
export interface SetupEvidence {
  source: EvidenceSource;
  detail: string;
  brain: BrainConnection;
  /** Connect it with `--this-repo`: it is part of this repository. */
  isForThisRepositoryOnly: boolean;
  /** What the user must be told before accepting it. */
  warning?: string;
}

/** One answer, as both the terminal and the agent offer it. */
export interface SetupOption {
  choice: SetupChoice;
  label: string;
  description: string;
  /** The command that carries the answer out; absent when nothing needs to run. */
  command?: string;
}

/** The setup question, for the terminal or an agent to ask. */
export interface SetupPlan {
  explanation: readonly string[];
  question: string;
  options: SetupOption[];
  note: string;
  /** Asked after a folder is chosen or created. */
  editorsQuestion: string;
  /** Likeliest first. */
  evidence: SetupEvidence[];
  suggestedChoice?: SetupChoice;
  current: BrainResolution;
}

/** Why a place cannot be connected. */
export enum AccessProblem {
  UnsupportedPlace = "unsupported-place",
  NotFound = "not-found",
  NotAFolder = "not-a-folder",
  TooBroad = "too-broad",
  InLinkedWorktree = "in-linked-worktree",
  NotEmpty = "not-empty",
  NotReadable = "not-readable",
  NotWritable = "not-writable",
  CheckFileLeft = "check-file-left",
  RemoteNotReadable = "remote-not-readable",
  NoPushPermission = "no-push-permission",
  NotInRepository = "not-in-repository",
  NotAMap = "not-a-map",
  MapLeavesBrain = "map-leaves-brain",
  ConflictingOptions = "conflicting-options",
  PublicationNotAccepted = "publication-not-accepted",
}

/** A failed folder check. */
export interface FolderProblem {
  problem: AccessProblem;
  /** The check's own file, when the folder would not let it be removed. */
  leftBehindPath?: string;
}

/** What asking a host about push permission established. */
export enum PushPermission {
  Granted = "granted",
  Denied = "denied",
  Unknown = "unknown",
}

/** What happened to the brain's map page. */
export enum MapOutcome {
  Written = "written",
  AlreadyThere = "already-there",
  /** A git brain's map goes in through a pull request; its sections are stored in the setting meanwhile. */
  NeedsPullRequest = "needs-pull-request",
}

/** What to connect. */
export interface ConnectRequest {
  place?: string;
  isNone?: boolean;
  isForThisRepository?: boolean;
  shouldCreate?: boolean;
  /** Omitted keeps the stored answer, or assumes others can edit. */
  editors?: BrainEditors;
  /** The map page the user approved, written as it is. */
  approvedMapText?: string;
  /** The user was shown the place's publishing warning and accepted it. */
  isPublicationAccepted?: boolean;
}

/** The flags of `muggle brain connect`. */
export interface ConnectOptions {
  place?: string;
  thisRepo?: boolean;
  none?: boolean;
  create?: boolean;
  shared?: boolean;
  onlyMe?: boolean;
  allowPublic?: boolean;
  /** File holding the map the user approved. */
  map?: string;
}

/** Whether connecting worked. */
export enum ConnectOutcome {
  Connected = "connected",
  Refused = "refused",
}

/** A refused place; nothing was saved. */
export interface ConnectRefusal {
  outcome: ConnectOutcome.Refused;
  problem: AccessProblem;
  message: string;
  /** What the user must be told before accepting the place, when that is all that is missing. */
  warning?: string;
}

/** A saved choice. */
export interface ConnectSuccess {
  outcome: ConnectOutcome.Connected;
  /** Absent when the choice was none. */
  brain?: BrainConnection;
  /** What now applies in the current repository, which may have a choice of its own. */
  resolution: BrainResolution;
  isPushUnverified: boolean;
  /** Saved for the current repository rather than as the default. */
  isForThisRepositoryOnly: boolean;
  mapOutcome?: MapOutcome;
  /** Present for a folder without a map, with the outline it was drafted from; written only once approved. */
  draftMap?: BrainMap;
  outline?: KnowledgeBaseOutline;
  /** The line that shares a git brain with a team; present only in a repository known not to be public. */
  instructionLine?: string;
}

export type ConnectResult = ConnectSuccess | ConnectRefusal;

/** A place whose repository is public, or may be. */
export interface PublishingRisk {
  /** Its host said so, rather than not answering. */
  isKnownPublic: boolean;
  /** What the user must be told before accepting it. */
  warning: string;
}

/** A place that passed its checks. */
export interface InspectedPlace {
  place: BrainLocation;
  isPushUnverified: boolean;
  /** Part of the current repository, so it is saved for that repository alone. */
  isForThisRepositoryOnly: boolean;
  /** Absent when nothing written there would be published. */
  publishingRisk?: PublishingRisk;
}

/** The edges setup acts through. */
export interface SetupDeps extends VisibilityDeps {
  cwd: string;
  homeDirectory: string;
  /** Reads a git remote without changing it or asking for credentials in the terminal. */
  canReadRemote: (url: string) => boolean;
}
