import type { GitRunner } from "../documents/types.js";
import type { BrainConnection } from "../setting/types.js";
import type { RepositoryVisibility, VisibilityDeps } from "../visibility/types.js";

/** How a text is checked: wording from a design belongs in code, so quotes are looked for in prose only. */
export enum TextKind {
  Prose = "prose",
  Code = "code",
}

/** One text about to be published. */
export interface PublishedText {
  /** Says where the text is, in a refusal. */
  label: string;
  text: string;
  kind: TextKind;
}

/** What gives a brain away. */
export enum LeakKind {
  Location = "location",
  Name = "name",
  Quote = "quote",
}

/** One thing that gives a brain away. */
export interface LeakFinding {
  kind: LeakKind;
  /** The text it is in. */
  label: string;
  /** The words that matched. */
  matched: string;
}

/** A repository something is published to. */
export interface LeakTarget {
  /** Undefined when the remote names no known repository, which counts as public. */
  repositoryKey?: string;
}

/** What is being published, where, and from which repository. */
export interface LeakRequest {
  cwd: string;
  /** A design location the repository's instructions name in prose. */
  namedPlace?: string;
  targets: LeakTarget[];
  texts: PublishedText[];
  /** The user's own request, which is no quote. */
  exemptText?: string;
  /** Why part of what is published could not be read, which refuses wherever a brain must be protected. */
  unreadReason?: string;
}

/** Whether publishing is safe. */
export enum LeakOutcome {
  Clear = "clear",
  Refused = "refused",
  /** The check could not finish, which refuses too. */
  Unchecked = "unchecked",
}

/** A target that may not receive the text. */
export interface RefusedTarget extends LeakTarget {
  visibility: RepositoryVisibility;
}

/** The result of a leak check; only {@link LeakOutcome.Clear} may be published. */
export type LeakCheck =
  | { outcome: LeakOutcome.Clear }
  | { outcome: LeakOutcome.Refused; findings: LeakFinding[]; target: RefusedTarget }
  | { outcome: LeakOutcome.Unchecked; reason: string };

/** What one brain's scan found, or why it could not finish. */
export interface BrainScan {
  brain: BrainConnection;
  findings: LeakFinding[];
  failure?: string;
}

/** The edges a leak check acts through. */
export interface LeakDeps extends VisibilityDeps {
  runGit: GitRunner;
  homeDirectory: string;
}

/** Every ref of one kind, as the option both `git push` and `git log` take. */
export enum PushRefs {
  Branches = "--branches",
  Tags = "--tags",
}

/** What to push; the branch's own push remote and `HEAD` when left out. */
export interface PushRequest {
  cwd: string;
  /** A remote's name or URL. */
  remote?: string;
  /** Branches or commits being pushed; empty when the push only deletes. */
  revisions?: string[];
  /** Pushed besides the revisions. */
  refs?: PushRefs[];
}

/** A push as git resolved it, before any commit is read. */
export interface PushPlan {
  cwd: string;
  targets: LeakTarget[];
  /** The remote whose known branches tell what the targets hold already. */
  remoteName?: string;
  commits: string[];
  refs: PushRefs[];
  /** Names of the branches and tags pushed. */
  names: string[];
}

/** What a push would publish, and where. */
export interface PushContents {
  targets: LeakTarget[];
  texts: PublishedText[];
  /** See {@link LeakRequest.unreadReason}. */
  unreadReason?: string;
}
