import type { BrainSection } from "../map/types.js";

/** What a stored choice points at. */
export enum BrainKind {
  Folder = "folder",
  Git = "git",
  /** The user chose to have no brain. */
  None = "none",
}

/** Who can edit a brain, which decides whether a tick in a document counts as approval. */
export enum BrainEditors {
  OnlyMe = "only-me",
  Shared = "shared",
}

/** A connected brain. */
export interface BrainConnection {
  kind: BrainKind.Folder | BrainKind.Git;
  /** An absolute folder, or a git URL without credentials. */
  location: string;
  name: string;
  /** Relative to the brain's root. */
  mapPath: string;
  /** Paths relative to the brain's root, used for what the map does not state. */
  sections: Partial<Record<BrainSection, string>>;
  editors: BrainEditors;
  /** The user accepted this place while its host said it was public. */
  isPublicAccepted?: boolean;
}

/** A stored choice: a brain, or none on purpose. */
export type BrainChoice = BrainConnection | { kind: BrainKind.None };

/** The user's stored choices; a missing one was never made. */
export interface BrainSetting {
  default?: BrainChoice;
  /** By repository key. */
  repositories: Record<string, BrainChoice>;
}

/** A parsed location. */
export interface BrainLocation {
  kind: BrainKind.Folder | BrainKind.Git;
  location: string;
  /** Equal for every spelling of one place. */
  identity: string;
}

/** What a written location is read against. */
export interface LocationContext {
  baseDirectory: string;
  homeDirectory: string;
  platform: NodeJS.Platform;
}

/** The rule that decided a lookup. */
export enum BrainRule {
  InstructionLine = "instruction-line",
  NamedInInstructions = "named-in-instructions",
  PersonalRepository = "personal-repository",
  PersonalDefault = "personal-default",
  NoSetting = "no-setting",
}

/** Whether the brain a lookup found can be used. */
export enum BrainResolutionStatus {
  Ready = "ready",
  Unreachable = "unreachable",
  Unconfirmed = "unconfirmed",
  None = "none",
}

/** A lookup's result; only `brain` may be opened, never `candidate`. */
export type BrainResolution =
  | { status: BrainResolutionStatus.Ready | BrainResolutionStatus.Unreachable; rule: BrainRule; brain: BrainConnection }
  | {
      status: BrainResolutionStatus.Unconfirmed;
      rule: BrainRule;
      /** The location as the repository wrote it. */
      namedPlace: string;
      /** What confirming would connect; absent when the location is of no supported kind. */
      candidate?: BrainConnection;
    }
  | { status: BrainResolutionStatus.None; rule: BrainRule };

/** What a lookup starts from. */
export interface ResolveBrainRequest {
  cwd: string;
  /** A location the repository's instructions name in prose. */
  namedPlace?: string;
  dataDir?: string;
  homeDirectory?: string;
}
