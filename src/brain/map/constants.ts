import { BrainSection, type BrainMapPlace } from "./types.js";

/** The map's file name when the setting names none. */
export const BRAIN_MAP_FILE_NAME = "MUGGLE-BRAIN.md";

/** The sections a new brain starts with. */
export const STARTER_PLACES: readonly BrainMapPlace[] = [
  { label: "Decisions", path: BrainSection.Decisions, holds: "What was decided, and why" },
  { label: "Designs", path: BrainSection.Designs, holds: "How each change will work, approved before it is built" },
  { label: "Facts", path: BrainSection.Facts, holds: "What is true about the product and its customers" },
];

/** The writing rules a new brain starts with. */
export const STARTER_WRITING_RULES: readonly string[] = [
  "Keep each fact in one place and link to it from elsewhere.",
  "Record a decision with its reason and its date.",
  "When a decision replaces an earlier one, link the two.",
  "Never write down passwords, keys or personal data.",
];

/** Line under the map's title, for an agent that does not run Muggle Works. */
export const MAP_INTRODUCTION = "This page is the map of this knowledge base. Read it first: it says what lives where and how documents are written.";

/** Heading above the map's table. */
export const PLACES_HEADING = "What lives where";

/** Heading above the map's writing rules. */
export const WRITING_RULES_HEADING = "How documents are written";

/** Column headers of the map's table. */
export const SECTION_COLUMN = "Section";
export const PATH_COLUMN = "Path";
export const HOLDS_COLUMN = "Holds";

/** A line opening or closing a fenced code block. */
export const CODE_FENCE = /^\s*(?:```|~~~)/;

/** A heading, with its level and text; read through `parseHeading`. */
export const MARKDOWN_HEADING = /^(#{1,6})\s+(\S.*)$/;

/** A bullet, with its text. */
export const MARKDOWN_BULLET = /^\s*[-*+]\s+(\S.*)$/;

/** A whole cell that is one Markdown link, with its target. */
export const MARKDOWN_LINK = /^\[[^\]]*\]\(([^)]+)\)$/;

/** The row under a table's header. */
export const TABLE_DIVIDER = /^[\s|:-]+$/;

/** A path from a root, a drive, a home folder or a network share. */
export const ROOTED_PATH = /^(?:[\\/~]|[A-Za-z]:)/;

// eslint-disable-next-line no-control-regex
export const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** Characters some file systems ignore in a name. */
export const IGNORABLE_CHARACTERS = /\p{Default_Ignorable_Code_Point}/gu;

/** A git directory's name, or the short name Windows gives it. */
export const GIT_DIRECTORY_NAME = /^(?:\.git|git~\d+)$/;

/** Folders holding installed packages, never written knowledge. */
export const DEPENDENCY_FOLDER_NAMES: ReadonlySet<string> = new Set([
  "node_modules", "bower_components", "vendor", "venv", "site-packages", "__pycache__",
]);

/** Extensions of files whose first heading the outline reads. */
export const MARKDOWN_EXTENSIONS: ReadonlySet<string> = new Set([".md", ".markdown", ".mdx"]);

/** Files an operating system or sync service leaves in an otherwise empty folder. */
export const SYSTEM_LITTER_FILE_NAMES: ReadonlySet<string> = new Set([".DS_Store", "desktop.ini", "Thumbs.db", ".dropbox"]);

/** Most folders one outline lists. */
export const MAX_OUTLINE_FOLDERS = 200;

/** Deepest folder level one outline lists, the root being zero. */
export const MAX_OUTLINE_DEPTH = 5;

/** Most headings listed per folder; each costs a file read, which a synced folder may have to download. */
export const MAX_HEADINGS_PER_FOLDER = 8;

/** Bytes read from a file to find its first heading. */
export const HEADING_SCAN_BYTES = 4096;
