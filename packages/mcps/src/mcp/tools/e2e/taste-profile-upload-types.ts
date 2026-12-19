/**
 * Shapes for the taste profile upload tool.
 */

import type {
  ITasteCustomDiscipline,
  ITasteProfile,
  ITasteProfileSectionUpdate,
  ITasteSectionBudgetViolation,
  ITasteSectionShrink,
  ITasteUploadedPreference,
  TasteDisciplineId,
} from "../../../shared/taste-profile/types.js";

/** What happened to one upload attempt. */
export enum TasteProfileUploadOutcome {
  /** The screened profile was sent. */
  Uploaded = "uploaded",
  /** `tasteProfileUpload` is `ask` and this upload was not approved; run the gate's picker. */
  NeedsConsent = "needs-consent",
  /** `tasteProfileUpload` is `never`; nothing was sent. */
  Refused = "refused",
  /** The local profile has no section to send. */
  NothingToUpload = "nothing-to-upload",
  /** A section's Code or other-disciplines allowance exceeds the character budget; nothing was sent. */
  OverBudget = "over-budget",
  /** A section would drop more than a quarter of the server copy's preferences or signals; nothing was sent. */
  HeldShrink = "held-shrink",
}

/** The PUT body: the sections, and every custom discipline definition on the machine, an empty list when there are none. */
export interface ITasteProfileUploadBody extends ITasteProfileSectionUpdate<ITasteUploadedPreference> {
  customDisciplines: ITasteCustomDiscipline[];
}

/** What the backend accepted from one upload. */
export interface ITasteProfilePutOutcome {
  sentSections: ITasteProfileUploadBody;
  /** Disciplines the backend refused; the rest was sent without their preferences. */
  heldBackDisciplines: TasteDisciplineId[];
  remoteProfile: unknown;
}

/** Options for one upload attempt. */
export interface ITasteProfileUploadRequest {
  hasUserApprovedThisUpload: boolean;
  /** The user saw what a held upload would drop from the server copy and chose to upload anyway. */
  hasUserConfirmedShrink?: boolean;
  correlationId: string;
  /** Muggle home directory to use instead of `~/.muggle-ai` (tests). */
  dataDirOverride?: string;
}

/**
 * Result of one upload attempt.
 *
 * Output shape: `{ outcome: "uploaded", message: "...", redactionCount: 1, keptLocalPreferenceCount: 2, keptLocalChatPreferenceCount: 1, heldBackDisciplines: ["Email"], uploadedProjectIds: ["p1"], hasUploadedUserSection: true, remoteProfile: {...} }`
 */
export interface ITasteProfileUploadResult {
  outcome: TasteProfileUploadOutcome;
  message: string;
  /** Spans redacted by the screen; present once the profile was screened. */
  redactionCount?: number;
  /** Disciplines whose taste stayed on this machine because the backend does not accept them yet. */
  heldBackDisciplines?: TasteDisciplineId[];
  hasUploadedUserSection?: boolean;
  uploadedProjectIds?: string[];
  overBudgetSections?: ITasteSectionBudgetViolation[];
  /** Sections the upload would shrink against the server copy, with the statements it would drop. */
  shrunkSections?: ITasteSectionShrink[];
  /** Preferences that stayed on this machine: way-of-working ones, and chat-derived ones unless `tasteChatUpload` is `always`. */
  keptLocalPreferenceCount?: number;
  /** Chat-derived preferences that stayed on this machine only because `tasteChatUpload` is not `always`. */
  keptLocalChatPreferenceCount?: number;
  /** The profile the backend holds after the upload. */
  remoteProfile?: unknown;
  /** The screened profile that was, or would be, sent. */
  screenedProfile?: ITasteProfile<ITasteUploadedPreference>;
}
