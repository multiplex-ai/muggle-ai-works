import type { BrainMap, BrainSection } from "../map/types.js";
import type { BrainConnection, BrainResolutionStatus } from "../setting/types.js";

/** Why a brain's document could not be read or written. */
export enum BrainDocumentProblem {
  Unreachable = "unreachable",
  /** The path leaves the brain, passes through a link, or is not a Markdown file. */
  NotADocument = "not-a-document",
  TooLarge = "too-large",
  NotText = "not-text",
  AlreadyExists = "already-exists",
  /** This slot did not write the document. */
  NotOwned = "not-owned",
  /** The document was edited after it was read. */
  Changed = "changed",
  LooksSecret = "looks-secret",
  /** A git brain is written only through a worktree of it. */
  ReadOnly = "read-only",
  /** What keeps the brain's text out of public places could not be saved. */
  NotProtected = "not-protected",
}

/** One document, with its text exactly as stored. */
export interface BrainDocument {
  /** Relative to the brain's root, with forward slashes. */
  path: string;
  text: string;
}

/** One document's bytes. */
export interface DocumentBytes {
  path: string;
  bytes: Buffer;
}

/** Paths of a brain's documents. */
export interface DocumentListing {
  paths: string[];
  /** Whether some documents were left out: too many, too deep or unreadable. */
  isIncomplete: boolean;
}

/** Where documents are read from, the same for both kinds of brain. */
export interface DocumentSource {
  list: () => DocumentListing;
  /** @returns undefined when there is no such document. */
  read: (path: string) => Buffer | undefined;
  /** Reads many, leaving out any that cannot be read. */
  readEach: (paths: string[]) => Iterable<DocumentBytes>;
}

/** A folder a brain is read from and written to. */
export interface FolderRoot {
  location: string;
  /** Where the location led when the brain was opened; leading elsewhere later is refused. */
  realPath: string;
  /** The folder did not exist yet, so the first write creates it. */
  isNew: boolean;
}

/** A brain ready to read. */
export interface OpenBrain {
  connection: BrainConnection;
  /** Absent when the brain has no readable map page. */
  map?: BrainMap;
  sections: Record<BrainSection, string>;
  source: DocumentSource;
  /** Absent for a git brain, which is read-only here. */
  folder?: FolderRoot;
  dataDir: string;
}

/** The result of opening what a lookup found. */
export type OpenBrainResult =
  | { status: BrainResolutionStatus.Ready; brain: OpenBrain }
  | { status: Exclude<BrainResolutionStatus, BrainResolutionStatus.Ready> };

/** One finished git command. */
export interface GitOutcome {
  exitCode: number;
  stdout: Buffer;
}

/** How one git command runs. */
export interface GitOptions {
  cwd: string;
  timeoutMs: number;
  input?: string;
  /** Protocols the command may use, colon-separated; absent when it stays local. */
  protocols?: string;
}

/** Runs git; null when it could not start or ran out of time. */
export type GitRunner = (args: string[], options: GitOptions) => GitOutcome | null;

/** The edges opening a brain acts through. */
export interface OpenBrainDeps {
  dataDir: string;
  runGit: GitRunner;
}

/** One file in a git tree. */
export interface GitTreeFile {
  objectId: string;
  size: number;
}

/** One document a search found. */
export interface BrainSearchHit {
  path: string;
  /** Its first heading, else its path. */
  title: string;
  section?: BrainSection;
  /** The line matching most of the words. */
  excerpt: string;
  lineNumber: number;
}

/** What a search found, best first. */
export interface BrainSearchResult {
  hits: BrainSearchHit[];
  /** Whether more documents matched, or some could not be searched. */
  isIncomplete: boolean;
}

/** The wording to look for. */
export interface QuoteSource {
  /** The brain's location. */
  location: string;
  /** Wording that is the user's own, never counted as a quote. */
  exemptText?: string;
  dataDir?: string;
}

/** A text to compare with a brain's remembered wording. */
export interface QuoteQuery extends QuoteSource {
  text: string;
}
