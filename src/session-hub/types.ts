/** Agent program whose sessions Session Hub collects and prepares. */
export enum HarnessKind {
  ClaudeCode = "claude-code",
  Codex = "codex",
}

/** Who spoke a turn of the neutral session form. */
export enum TurnRole {
  User = "user",
  Assistant = "assistant",
}

/** Source content the neutral form counts but never carries. */
export enum OmittedKind {
  Reasoning = "reasoning",
  SubAgentRun = "sub-agent-run",
  Attachment = "attachment",
  Image = "image",
  AbandonedBranch = "abandoned-branch",
  HarnessContext = "harness-context",
}

/** How much of a session the destination inherits. */
export enum FidelityLevel {
  Full = "full",
  Rebuilt = "rebuilt",
  Briefed = "briefed",
}

/** One thing a reactivation does or does not carry to its destination. */
export enum CarryOverItem {
  Turns = "turns",
  NativeToolCalls = "native-tool-calls",
  ToolCallsAsText = "tool-calls-as-text",
  Reasoning = "reasoning",
  SubAgentRuns = "sub-agent-runs",
  Attachments = "attachments",
  Images = "images",
  AbandonedBranches = "abandoned-branches",
  TranscriptReference = "transcript-reference",
  WorkingFiles = "working-files",
}

/** Lifecycle of a handoff in the archive's queue. */
export enum HandoffStatus {
  Waiting = "waiting",
  Preparing = "preparing",
  Started = "started",
  Failed = "failed",
}

/** Why a destination machine could not prepare a handoff. */
export enum HandoffFailureCode {
  UnreadableRequest = "UNREADABLE_REQUEST",
  NoCheckout = "NO_CHECKOUT",
  UnsupportedLevel = "UNSUPPORTED_LEVEL",
  WriteFailed = "WRITE_FAILED",
}

/** What one sync pass did with one source session. */
export enum SyncOutcome {
  Unchanged = "unchanged",
  Appended = "appended",
  Replaced = "replaced",
  Failed = "failed",
}

/** Why a sync pass sent nothing. */
export enum SyncIdleReason {
  SyncOff = "sync-off",
  NotPaired = "not-paired",
  PausedFromPhone = "paused-from-phone",
  MachineRemoved = "machine-removed",
}

/** One turn of the neutral session form; tool calls and their results are text inside the assistant turn. */
export interface NeutralTurn {
  role: TurnRole;
  text: string;
  timestamp: string | null;
  toolCallCount: number;
}

/** How many items of each omitted kind the source held. */
export type OmittedCounts = Record<OmittedKind, number>;

/** The repository a session worked in: a reference only, never its files. */
export interface ProjectReference {
  cwd: string;
  repositoryUrl: string | null;
  branch: string | null;
  lastCommit: string | null;
}

/** Everything about a session except its turns and native lines. */
export interface SessionHeader {
  formatVersion: number;
  harness: HarnessKind;
  nativeSessionId: string;
  title: string;
  startedAt: string | null;
  updatedAt: string | null;
  model: string | null;
  project: ProjectReference;
  omitted: OmittedCounts;
  parentArchiveSessionId: string | null;
}

/** A harness session in the one form every harness converts through. */
export interface NeutralSession {
  header: SessionHeader;
  turns: NeutralTurn[];
}

/** A session read from its harness store: the neutral form plus its masked native lines. */
export interface CollectedSession {
  session: NeutralSession;
  nativeLines: string[];
}

/** Plaintext of one sealed archive segment; the newest segment's header is the session's. */
export interface SessionSegment {
  header: SessionHeader;
  firstTurnIndex: number;
  turns: NeutralTurn[];
  firstNativeLineIndex: number;
  nativeLines: string[];
}

/** An X25519 key pair as base64 raw 32-byte keys. */
export interface EnvelopeKeyPair {
  publicKey: string;
  privateKey: string;
}

/** Fixed ephemeral key and nonce, for reproducible interop vectors only. */
export interface EnvelopeSealOverrides {
  ephemeralPrivateKey?: string;
  nonce?: Buffer;
}

/** A destination a session can be reactivated on. */
export interface ReactivationDestination {
  machineId: string;
  harness: HarnessKind;
}

/** One fidelity level offered for a destination, with what it carries and loses. */
export interface FidelityOption {
  level: FidelityLevel;
  isRecommended: boolean;
  carried: CarryOverItem[];
  lost: CarryOverItem[];
}

/** What the fidelity choice reads from a session. */
export interface FidelityInput {
  harness: HarnessKind;
  omitted: OmittedCounts;
  toolCallCount: number;
  hasNativeLines: boolean;
}

/** Plaintext of a handoff, sealed by the phone to the destination machine's key. */
export interface HandoffRequest {
  sourceArchiveSessionId: string;
  destinationHarness: HarnessKind;
  level: FidelityLevel;
  header: SessionHeader;
  turns: NeutralTurn[];
  nativeLines: string[];
}

/** Where a prepared session landed in its checkout, compared with the handoff's project reference. */
export interface CheckoutMatch {
  cwd: string;
  isOnBranch: boolean;
  hasCommit: boolean;
}

/** A session written into a destination harness's store. */
export interface PreparedSession {
  level: FidelityLevel;
  harness: HarnessKind;
  nativeSessionId: string | null;
  sessionPath: string;
  command: string;
}

/** Plaintext of a handoff report, sealed to the archive key. */
export interface HandoffResult {
  status: HandoffStatus;
  prepared: PreparedSession | null;
  checkout: CheckoutMatch | null;
  failureCode: HandoffFailureCode | null;
  message: string;
}

/** A converted session ready to write: its path inside the destination store and its JSONL lines. */
export interface DestinationSessionFile {
  nativeSessionId: string;
  relativePath: string[];
  lines: string[];
}

/** This machine's Session Hub settings; sync stays off until the user enables it. */
export interface MachineSettings {
  machineId: string;
  machineLabel: string;
  isSyncEnabled: boolean;
  machineKeyPair: EnvelopeKeyPair;
  archivePublicKey: string | null;
  enabledAt: string | null;
}

/** What the collector remembers about one source file between passes. */
export interface SourceSyncRecord {
  archiveSessionId: string;
  revision: number;
  uploadedTurnCount: number;
  uploadedNativeLineCount: number;
  uploadedSegmentCount: number;
  turnsDigest: string;
  nativeDigest: string;
  fileSize: number;
  fileModifiedMs: number;
}

/** The collector's state file: one record per source file, plus lineage of sessions this machine prepared. */
export interface SyncState {
  sources: Record<string, SourceSyncRecord>;
  parentArchiveSessionIdByNativeId: Record<string, string>;
  parentArchiveSessionIdByBriefPath: Record<string, string>;
  checkouts: CheckoutInventoryEntry[];
}

/** What to send for one session this pass. */
export interface SyncPlan {
  outcome: SyncOutcome;
  revision: number;
  segments: SessionSegment[];
}

/** One source session file and the harness that wrote it. */
export interface SourceSessionFile {
  harness: HarnessKind;
  path: string;
  size: number;
  modifiedMs: number;
}

/** Where Session Hub reads harness stores and keeps its own files. */
export interface SessionHubPaths {
  claudeProjectsDir: string;
  codexSessionsDir: string;
  settingsFile: string;
  syncStateFile: string;
  handoffsDir: string;
}

/** The repository a local checkout was cloned from. */
export interface CheckoutInventoryEntry {
  repositoryUrl: string;
  cwd: string;
}

/** Git facts about one directory, or null fields where it is not a checkout. */
export interface GitCheckoutFacts {
  repositoryUrl: string | null;
  branch: string | null;
  headCommit: string | null;
}

/** A machine as the archive lists it. */
export interface ArchiveMachine {
  machineId: string;
  publicKey: string;
  isSyncPaused: boolean;
  lastSeenAtMs: number | null;
}

/** A queued handoff as the archive lists it; its content is sealed. */
export interface ArchiveHandoff {
  handoffId: string;
  destinationMachineId: string;
  status: HandoffStatus;
  sealedRequest: string;
}

/** One session segment upload. */
export interface SegmentUpload {
  archiveSessionId: string;
  machineId: string;
  harness: HarnessKind;
  revision: number;
  segmentIndex: number;
  sealedSegment: string;
}

/** The archive API calls Session Hub makes from a machine. */
export interface ArchiveApi {
  getArchivePublicKey(): Promise<string | null>;
  registerMachine(machine: { machineId: string; publicKey: string; sealedLabel: string }): Promise<void>;
  getMachine(machineId: string): Promise<ArchiveMachine | null>;
  reportMachinePresence(machineId: string, sealedInventory: string): Promise<void>;
  uploadSegment(upload: SegmentUpload): Promise<void>;
  listWaitingHandoffs(machineId: string): Promise<ArchiveHandoff[]>;
  claimHandoff(handoffId: string, machineId: string): Promise<boolean>;
  reportHandoff(report: { handoffId: string; machineId: string; status: HandoffStatus; sealedResult: string }): Promise<void>;
}

/** Git probes, injected so tests never touch a real repository. */
export interface GitProbe {
  factsOf(cwd: string): GitCheckoutFacts;
  hasCommit(cwd: string, commit: string): boolean;
}

/** Everything one Session Hub pass needs from its surroundings. */
export interface SessionHubDeps {
  paths: SessionHubPaths;
  archive: ArchiveApi;
  git: GitProbe;
  nowMs: () => number;
}

/** What one pass did, for the CLI to print. */
export interface SessionHubPassReport {
  idleReason: SyncIdleReason | null;
  outcomes: Record<SyncOutcome, number>;
  handoffs: { handoffId: string; status: HandoffStatus; message: string }[];
}
