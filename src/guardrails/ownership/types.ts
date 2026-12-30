import type { ChangeIdentity } from "../types.js";

/** One PR a muggle-do slot tracks, and the session that owns the slot's watch when one does. */
export interface TrackedPr {
  prUrl: string;
  ownerSessionId?: string;
}

/** Where a piece of work was done: the directory it ran in, and the repo and branch checked out there when known. */
export interface WorkSite {
  directory?: string;
  change?: ChangeIdentity;
}

/**
 * A pull request as a command or its output names it.
 *
 * Output shape: `{ prNumber: 7, repoPath: "acme/web" }`; `repoPath` is absent when only the number is known.
 */
export interface NamedPr {
  prNumber: number;
  repoPath?: string;
}
