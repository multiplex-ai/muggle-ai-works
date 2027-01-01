/** What a guarded filesystem call does to a path. */
export enum FileAccessKind {
  Read = "read",
  Write = "write",
  List = "list",
  Stat = "stat",
  Delete = "delete",
}

/** Whether a root may be written, or only read. */
export enum RootAccessMode {
  ReadWrite = "read-write",
  ReadOnly = "read-only",
}

/** Why a root is on the allowlist, shown by `muggle watch audit`. */
export enum IsolationRootPurpose {
  ClaudeConfig = "claude-config",
  ClaudeGlobalConfig = "claude-global-config",
  CodexHome = "codex-home",
  MuggleData = "muggle-data",
  MugglePackage = "muggle-package",
}

/** One allowed folder or file. */
export interface IsolationRoot {
  purpose: IsolationRootPurpose;
  /** Absolute path, as resolved when the guard was built. */
  path: string;
  /** A file root admits only itself; a directory root admits everything under it. */
  isFile: boolean;
  access: RootAccessMode;
}

/** A guarded access the allowlist refused. */
export interface PathGuardRefusal {
  at: string;
  access: FileAccessKind;
  /** The path as the caller passed it. */
  requestedPath: string;
  /** The path after `..`, links and junctions were resolved. */
  resolvedPath: string;
  reason: string;
}

/** Receives every refusal before the guard throws, so it lands in the ledger. */
export type PathGuardRefusalSink = (refusal: PathGuardRefusal) => void;

/** A guard that is enforcing: its roots and where refusals go. */
export interface ActivePathGuard {
  roots: IsolationRoot[];
  platform: NodeJS.Platform;
  onRefusal: PathGuardRefusalSink;
}

/** A layer of the isolation promise and whether this machine enforces it. */
export enum ConfinementLevel {
  /** Checked in the service's own code before every access. */
  CodeGuard = "code-guard",
  /** Enforced by the operating system around the whole process. */
  OsConfined = "os-confined",
  /** Present in the generated scheduler entry, not verified on a host of this platform by the build. */
  OsConfinedUnverified = "os-confined-unverified",
  NotEnforced = "not-enforced",
}

/** The isolation layers the audit names. */
export enum ConfinementLayer {
  FileAccess = "file-access",
  ChildProcesses = "child-processes",
  RunAsUser = "run-as-user",
  OperatingSystem = "operating-system",
}

/** One row of the confinement table. */
export interface ConfinementRow {
  layer: ConfinementLayer;
  level: ConfinementLevel;
  detail: string;
}

/** Child-process rules the service runs under. */
export interface ChildProcessPolicy {
  executables: readonly string[];
  /** The working directory a child starts in when the caller names none. */
  defaultCwd: string;
}

/**
 * What `muggle watch audit` prints.
 *
 * Output shape: `{ roots: [...], executables: ["claude", "gh"], confinement: [{ layer: "file-access", level: "code-guard", detail: "…" }], refusals: [...] }`
 */
export interface IsolationAudit {
  platform: NodeJS.Platform;
  roots: IsolationRoot[];
  executables: readonly string[];
  environmentKeys: readonly string[];
  environmentPrefixes: readonly string[];
  confinement: ConfinementRow[];
  /** The newest refusals the ledger recorded, oldest first. */
  refusals: IsolationRefusalRecord[];
  /** Work that rides the scheduled tick outside the guard, named so the audit never overstates it. */
  unguardedSteps: string[];
}

/** One refusal as the ledger recorded it: a path the guard refused, or a program the runner refused. */
export interface IsolationRefusalRecord {
  at: string;
  kind: IsolationRefusalKind;
  subject: string;
  detail: string;
}

/** What a refusal refused. */
export enum IsolationRefusalKind {
  Path = "path",
  Program = "program",
}

/** Where the roots come from; the real ones unless a test injects its own. */
export interface IsolationRootSources {
  env: NodeJS.ProcessEnv;
  homeDir: string;
  muggleDataDir: string;
  /** The installed package the service runs from, read-only. */
  packageRootDir: string;
}
