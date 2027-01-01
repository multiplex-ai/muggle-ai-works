import type { CommandRunner } from "../../watch/types.js";

/** Who can see a repository, as its host reports it. */
export enum RepositoryVisibility {
  Public = "public",
  Private = "private",
  /** Visible to an organization's or an instance's members only. */
  Internal = "internal",
  /** The host did not say: treat as public when publishing, and never as a reason to drop protection. */
  Unknown = "unknown",
}

/** The edges a visibility lookup acts through. */
export interface VisibilityDeps {
  dataDir: string;
  nowMs: () => number;
  runCommand: CommandRunner;
}

/** One host lookup. */
export interface VisibilityQuery {
  executable: string;
  args: string[];
  readAnswer: (stdout: string) => unknown;
}

/** One remembered answer. */
export interface RememberedVisibility {
  visibility: RepositoryVisibility.Private | RepositoryVisibility.Internal;
  checkedAtMs: number;
}
