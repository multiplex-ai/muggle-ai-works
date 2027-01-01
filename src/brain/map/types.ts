/** The three sections Works reads and writes; the value is also the folder used when neither map nor setting names one. */
export enum BrainSection {
  Decisions = "decisions",
  Designs = "designs",
  Facts = "facts",
}

/** One row of the map: what a folder is called, where it is, and what it holds. */
export interface BrainMapPlace {
  label: string;
  /** Relative to the brain's root, with forward slashes. */
  path: string;
  holds: string;
}

/** The brain's map page. */
export interface BrainMap {
  name: string;
  places: BrainMapPlace[];
  writingRules: string[];
}

/** A Markdown heading line. */
export interface MarkdownHeading {
  level: number;
  text: string;
}

/** One folder of an existing knowledge base. */
export interface OutlineFolder {
  /** Relative to the root, with forward slashes; `.` is the root. */
  path: string;
  fileCount: number;
  /** The first heading of each Markdown file, up to a limit. */
  headings: string[];
}

/** The structure of an existing knowledge base, from which its map is drafted. */
export interface KnowledgeBaseOutline {
  folders: OutlineFolder[];
  isTruncated: boolean;
}

/** What laying out a starter brain did. */
export enum StarterOutcome {
  Created = "created",
  NotEmpty = "not-empty",
  NotAFolder = "not-a-folder",
}
