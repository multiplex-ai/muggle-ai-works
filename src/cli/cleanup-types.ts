import type { ElectronAppReleaseStream } from "../../packages/mcps/src/index.js";

/** What an entry under `~/.muggle-ai/electron-app` is on disk. */
export enum ElectronAppInstallKind {
  /** A real directory holding a studio build. */
  Directory = "directory",
  /** A link whose target directory exists; the runtime launches through it. */
  Link = "link",
  /** A link whose target is gone; nothing can launch from it. */
  BrokenLink = "broken-link",
}

/**
 * Options for the cleanup command.
 */
export interface ICleanupOptions {
  /** Keep only the active install (default: also keep the newest other install of each release lane). */
  all?: boolean;
  /** Dry run - show what would be deleted without deleting. */
  dryRun?: boolean;
  /** Also clean up obsolete skills. */
  skills?: boolean;
  /** Days of Studio run data to keep in each kept install, as typed after `--keep-run-days`. */
  keepRunDays?: string;
}

/**
 * What removing old installs did, or would do on a dry run.
 */
export interface IInstallCleanupOutcome {
  /** Installs removed, or that a dry run would remove. */
  removed: IInstalledVersion[];
  /** Bytes those installs held. */
  freedBytes: number;
  /** Installs that were due for removal but stayed because a running Studio executes from them. */
  keptForRunningStudio: IInstalledVersion[];
  /** Whether running processes could not be listed, so no install was removed. */
  isProcessListUnavailable: boolean;
}

/**
 * Bytes a directory tree holds and when anything in it last changed.
 */
export interface IDirectoryMeasurement {
  /** Total size of the files in the tree. */
  sizeBytes: number;
  /** Latest modification time of the directory or any entry under it, in epoch milliseconds. */
  lastWriteAtMs: number;
}

/**
 * One Studio run folder, `<install>/user_data/runtime/<session start>`.
 */
export interface IStudioRunFolder {
  /** Folder name, the Studio session's start, for example "2026-12-19T06-27-55.336Z". */
  folderName: string;
  /** Full path to the folder. */
  path: string;
  /** When the Studio session started, in epoch milliseconds, read from the folder name. */
  startedAtMs: number;
  /** Latest write anywhere in the folder, in epoch milliseconds. */
  lastWriteAtMs: number;
  /** Size in bytes. */
  sizeBytes: number;
}

/**
 * Run folders removed from one install, or that a dry run would remove.
 */
export interface IInstallRunDataCleanup {
  /** The install the run folders belong to. */
  install: IInstalledVersion;
  /** Run folders removed. */
  removedRunFolders: IStudioRunFolder[];
  /** Bytes those run folders held. */
  freedBytes: number;
}

/**
 * What pruning run data did across the kept installs, or would do on a dry run.
 */
export interface IRunDataCleanupOutcome {
  /** One entry per install that had run folders to remove. */
  installCleanups: IInstallRunDataCleanup[];
  /** Run folders removed across all installs. */
  removedRunFolderCount: number;
  /** Bytes freed across all installs. */
  freedBytes: number;
}

/**
 * One studio install directory, or link to one, under `~/.muggle-ai/electron-app`.
 */
export interface IInstalledVersion {
  /** Entry name, for example "1.13.9" or "1.13.9-staging". */
  directoryName: string;
  /** Version string. */
  version: string;
  /** Release stream the directory name places this install in. */
  releaseStream: ElectronAppReleaseStream;
  /** Full path to version directory. */
  path: string;
  /** Whether the entry is a directory, a live link, or a broken link. */
  kind: ElectronAppInstallKind;
  /** Where the link points, as stored in the link; set only for links. */
  linkTarget?: string;
  /** Size in bytes, run data included; 0 for links, whose bytes belong to their target. */
  sizeBytes: number;
  /** Bytes of that size under `user_data/runtime`, the folders Studio writes per run; 0 for links. */
  runDataBytes: number;
  /** Whether this is the directory the runtime launches the studio from. */
  isActive: boolean;
}

/**
 * Obsolete skill info.
 */
export interface IObsoleteSkill {
  /** Skill directory name. */
  name: string;
  /** Full path to skill directory. */
  path: string;
  /** Size in bytes. */
  sizeBytes: number;
}
