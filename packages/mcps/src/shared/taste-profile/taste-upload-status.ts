/**
 * Compares local taste sections with the copy last uploaded for each.
 */

import { createHash } from "crypto";

import { toCanonicalJson } from "./taste-canonical-json.js";
import { listSectionDisciplinesPresent, removeSectionDisciplinePreferences } from "./taste-discipline-filter.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import { screenTasteSection } from "./taste-profile-screen.js";
import {
  TasteSectionUploadStatus,
  type ITasteJoinedPreference,
  type ITasteProfile,
  type TasteDisciplineId,
  type ITasteSection,
  type ITasteSectionUploadReport,
  type ITasteSectionUploadState,
  type ITasteUploadedPreference,
  type TasteUploadState,
} from "./types.js";

/**
 * Hash of a screened section's preferences, independent of key order. `distilledAt` is left out so a
 * rebuild that yields the same preferences still matches the uploaded copy.
 * @param screenedSection - A section already passed through the screen.
 * @returns Hex SHA-256 digest.
 */
export function hashScreenedTasteSection(screenedSection: ITasteSection<ITasteUploadedPreference>): string {
  return createHash("sha256").update(toCanonicalJson(screenedSection.preferences)).digest("hex");
}

/**
 * Upload state for every section of a screened profile that is being uploaded.
 * @param screenedProfile - The screened profile, held-back preferences included.
 * @param uploadedAt - ISO-8601 upload time on this machine, for a section the backend returned no receipt time for.
 * @param heldBackDisciplines - Disciplines whose preferences were not sent.
 * @param serverUploadedAtBySection - The backend's receipt time per section, keyed by `user` or project id.
 * @returns State keyed by `user` or project id, hashing what was sent.
 */
export function buildTasteSectionUploadStates(
  screenedProfile: ITasteProfile<ITasteUploadedPreference>,
  uploadedAt: string,
  heldBackDisciplines: readonly TasteDisciplineId[] = [],
  serverUploadedAtBySection: Readonly<Record<string, string>> = {},
): TasteUploadState {
  return Object.fromEntries(
    listNamedTasteSections(screenedProfile).map(([sectionName, screenedSection]) => {
      const sectionHeldBackDisciplines = listSectionDisciplinesPresent(screenedSection, heldBackDisciplines);
      const sentSection = removeSectionDisciplinePreferences(screenedSection, sectionHeldBackDisciplines);
      return [
        sectionName,
        {
          uploadedAt: serverUploadedAtBySection[sectionName] ?? uploadedAt,
          screenedSectionHash: hashScreenedTasteSection(sentSection),
          ...(sectionHeldBackDisciplines.length > 0 ? { heldBackDisciplines: sectionHeldBackDisciplines } : {}),
        },
      ];
    }),
  );
}

/**
 * How one local section compares with what was last uploaded for it, screened as an upload now would screen it.
 * @param tasteSection - The local, unscreened section, each row joined with its context entry.
 * @param sectionUploadState - What was last uploaded for it, if anything.
 * @param isChatUploadAllowed - Whether `tasteChatUpload` lets chat-derived preferences leave the machine.
 * @returns The status and, once uploaded, when.
 */
export function resolveTasteSectionUploadReport(
  tasteSection: ITasteSection<ITasteJoinedPreference>,
  sectionUploadState: ITasteSectionUploadState | undefined,
  isChatUploadAllowed: boolean,
): ITasteSectionUploadReport {
  if (sectionUploadState === undefined) {
    return { status: TasteSectionUploadStatus.NeverUploaded };
  }
  const screenedSection = screenTasteSection(tasteSection, isChatUploadAllowed).screenedSection;
  const stillHeldBackDisciplines = listSectionDisciplinesPresent(
    screenedSection,
    sectionUploadState.heldBackDisciplines ?? [],
  );
  const comparedSection = removeSectionDisciplinePreferences(screenedSection, stillHeldBackDisciplines);
  if (hashScreenedTasteSection(comparedSection) !== sectionUploadState.screenedSectionHash) {
    return { status: TasteSectionUploadStatus.ChangedSinceUpload, uploadedAt: sectionUploadState.uploadedAt };
  }
  return {
    status:
      stillHeldBackDisciplines.length > 0
        ? TasteSectionUploadStatus.MatchesUploadedCopyExceptHeldBack
        : TasteSectionUploadStatus.MatchesUploadedCopy,
    uploadedAt: sectionUploadState.uploadedAt,
  };
}

/**
 * Upload status of every section in the local profile.
 * @param tasteProfile - The local profile, each row joined with its context entry.
 * @param uploadState - Recorded upload state.
 * @param isChatUploadAllowed - Whether `tasteChatUpload` lets chat-derived preferences leave the machine.
 * @returns Report keyed by `user` or project id.
 *
 * Output shape: `{ user: { status: "matches-uploaded-copy", uploadedAt: "..." }, p1: { status: "never-uploaded" } }`
 */
export function resolveTasteProfileUploadReports(
  tasteProfile: ITasteProfile<ITasteJoinedPreference>,
  uploadState: TasteUploadState,
  isChatUploadAllowed: boolean,
): Record<string, ITasteSectionUploadReport> {
  return Object.fromEntries(
    listNamedTasteSections(tasteProfile).map(([sectionName, tasteSection]) => [
      sectionName,
      resolveTasteSectionUploadReport(tasteSection, uploadState[sectionName], isChatUploadAllowed),
    ]),
  );
}