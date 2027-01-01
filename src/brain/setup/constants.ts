import { BrainSection } from "../map/types.js";
import { AccessProblem, EvidenceSource, SetupChoice, type SetupOption } from "./types.js";

/** Why a knowledge base helps, in two sentences. */
export const SETUP_EXPLANATION = [
  "Agents start every session without knowing what you decided before, so they ask again or decide differently.",
  "A knowledge base you own gives every agent your decisions and the reasons behind them, and new ones are added only when you approve.",
] as const;

export const SETUP_QUESTION = "Where do you keep your project knowledge?";

/** The four answers, in the order they are offered. */
export const SETUP_OPTIONS: readonly SetupOption[] = [
  {
    choice: SetupChoice.Folder,
    label: "A folder on this computer",
    description: "Including a synced folder. Nothing in it is moved or reorganized.",
    command: "muggle brain connect <folder>",
  },
  {
    choice: SetupChoice.GitRepository,
    label: "A Git repository",
    description: "Designs arrive as pull requests, for teams that review changes first.",
    command: "muggle brain connect <git url>",
  },
  {
    choice: SetupChoice.CreateOne,
    label: "Create one for me",
    description: "A new folder with a map and places for decisions, designs and facts.",
    command: "muggle brain connect <new folder> --create",
  },
  {
    choice: SetupChoice.NotNow,
    label: "Not now",
    description: "Designs stay in the repository being changed. Run `muggle brain setup` whenever you want one.",
    command: "muggle brain connect --none",
  },
];

export const SETUP_NOTE =
  "Online documents cannot be connected yet; a synced folder of ordinary files works today. " +
  "To use a different place for one repository, run `muggle brain connect <place> --this-repo` in it.";

export const EDITORS_QUESTION =
  "Can anyone else edit this folder? If not, ticking the box in a design approves it; if so, you approve in a session.";

/** How each kind of evidence is described. */
export const EVIDENCE_DETAILS: Readonly<Record<EvidenceSource, string>> = {
  [EvidenceSource.RepositoryInstructions]: "named in this repository's instructions",
  [EvidenceSource.EarlierDesigns]: "where an earlier design was written",
  [EvidenceSource.RepositoryDocs]: "this repository's own docs folder, for this repository only",
};

/** Said before a place inside a public repository is accepted. */
export const PUBLIC_REPOSITORY_WARNING =
  "The repository holding this place ({repository}) is public, so every design and decision written there is published for anyone to read.";

/** Said instead when the repository's host did not answer. */
export const UNCHECKED_REPOSITORY_WARNING =
  "Whether the repository holding this place ({repository}) is public could not be checked. If it is, every design and decision written there is published for anyone to read.";

/** Largest map file read. */
export const MAX_MAP_FILE_BYTES = 1_048_576;

/** What each refusal tells the user; `{place}` is the place refused. */
export const ACCESS_PROBLEM_MESSAGES: Readonly<Record<AccessProblem, string>> = {
  [AccessProblem.UnsupportedPlace]: "Enter a folder, or an https or ssh Git URL. A new knowledge base can only be created in a folder.",
  [AccessProblem.NotFound]: "{place} does not exist. Connect its drive, or add --create to start a new knowledge base there.",
  [AccessProblem.NotAFolder]: "{place} is a file, not a folder.",
  [AccessProblem.TooBroad]: "{place} holds your whole home folder. Choose a folder inside it.",
  [AccessProblem.InLinkedWorktree]: "{place} is inside a temporary worktree. Choose the repository's Git URL, or the folder in its main checkout.",
  [AccessProblem.NotEmpty]: "{place} already has files in it. Connect it without --create to keep them as they are.",
  [AccessProblem.NotReadable]: "{place} cannot be read.",
  [AccessProblem.NotWritable]: "{place} cannot be written to.",
  [AccessProblem.CheckFileLeft]: "{place} does not let files be removed, so the check could not clean up. Delete this file by hand:",
  [AccessProblem.RemoteNotReadable]: "{place} could not be read. Check the URL, and that Git on this computer is signed in to it.",
  [AccessProblem.NoPushPermission]: "You do not have permission to push to {place}.",
  [AccessProblem.NotInRepository]: "Run this inside the repository the choice is for.",
  [AccessProblem.NotAMap]: "The map file cannot be read, or has no table with Section and Path columns.",
  [AccessProblem.MapLeavesBrain]: "The map names a place outside the knowledge base: {place}",
  [AccessProblem.PublicationNotAccepted]: "{place} Nothing was saved. Once the user has read this and agreed, add --allow-public.",
  [AccessProblem.ConflictingOptions]: "Give one place or --none, at most one of --shared and --only-me, and --map only for a place that exists.",
};

/** The design slot's line naming where its document was written. */
export const DESIGN_DOC_LINE = /^[ \t]*(?:[-*][ \t]+)?Design doc:[ \t]*`?([^`\r\n]+)/m;

/** A pull or merge request URL, with its repository's URL. */
export const CHANGE_REQUEST_URL = /^(https:\/\/[^\s?#]+?)\/(?:pull|-\/merge_requests)\/\d+/;

/** Ending of a design slot's folder name. */
export const DESIGN_SLOT_SUFFIX = "-design";

/** Slot files and folders read for evidence. */
export const SLOT_STATE_FILE_NAME = "state.md";
export const SESSIONS_PATH_SEGMENTS = ["muggle-do", "sessions"] as const;

/** A repository's own docs folder. */
export const DOCS_FOLDER_NAME = "docs";

/** Folder names, lowercase, that usually hold each section. */
export const SECTION_FOLDER_NAMES: Readonly<Record<BrainSection, ReadonlySet<string>>> = {
  [BrainSection.Decisions]: new Set(["decisions", "decision", "adr", "adrs", "decision-log", "decision-records"]),
  [BrainSection.Designs]: new Set(["designs", "design", "design-docs", "specs", "spec", "rfcs", "rfc", "proposals"]),
  [BrainSection.Facts]: new Set(["facts", "reference", "product-facts", "research"]),
};

/** Start of the write check's file name. */
export const CHECK_FILE_PREFIX = ".muggle-write-check-";

/** Retries when removing the check's file, which a sync or antivirus program may briefly hold. */
export const CHECK_FILE_REMOVE_RETRIES = 5;

/** Longest one remote or host query may take. */
export const REMOTE_QUERY_TIMEOUT_MS = 20_000;

/** Lowest GitLab access level that can push. */
export const GITLAB_PUSH_ACCESS_LEVEL = 30;
