/**
 * Composes the taste profile store, the upload state store and the readable renderer: every change to the
 * profile or its upload state re-renders `profile.md`, which is never read back.
 */

import * as fs from "fs";
import * as path from "path";

import { clearTasteEffectJournals } from "./effect/taste-effect-store.js";
import {
  recordTasteApplicationReport,
  recordTasteComparisonResults,
  summarizeLocalTasteEffect,
} from "./effect/taste-effect-service.js";
import type {
  ITasteApplicationRecordResult,
  ITasteApplicationReport,
  ITasteComparisonResult,
  ITasteEffectSummary,
} from "./effect/types.js";
import { getTasteProfileViewPath } from "./taste-paths.js";
import { foldTasteSection } from "./taste-preference-fold.js";
import { trimSectionEvidenceToAllowances } from "./taste-profile-budget.js";
import { clearTasteProfile, readTasteProfile, writeTasteProfileSections } from "./taste-profile-store.js";
import { renderTasteProfileView } from "./taste-profile-view-renderer.js";
import { clearTasteUploadState, readTasteUploadState, recordTasteSectionUploads } from "./taste-upload-state-store.js";
import { buildTasteSectionUploadStates, resolveTasteProfileUploadReports } from "./taste-upload-status.js";
import type {
  ITasteProfile,
  ITasteProfileOverview,
  ITasteProfileSectionUpdate,
  ITasteSection,
  TasteDiscipline,
} from "./types.js";

function renderTasteProfileViewFile(tasteProfile: ITasteProfile, dataDirOverride?: string): void {
  const sectionUploadReports = resolveTasteProfileUploadReports(tasteProfile, readTasteUploadState(dataDirOverride));
  const effectSummary = summarizeLocalTasteEffect(tasteProfile, new Date(), dataDirOverride);
  const viewPath = getTasteProfileViewPath(dataDirOverride);
  fs.mkdirSync(path.dirname(viewPath), { recursive: true });
  fs.writeFileSync(viewPath, renderTasteProfileView(tasteProfile, sectionUploadReports, effectSummary), "utf-8");
}

/**
 * Read the local profile.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The stored profile with every preference's discipline resolved; empty when none is stored.
 */
export function readLocalTasteProfile(dataDirOverride?: string): ITasteProfile {
  return readTasteProfile(dataDirOverride);
}

/**
 * The local profile with each section's upload status, its effect, and the readable copy's path.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The overview.
 */
export function getLocalTasteProfileOverview(dataDirOverride?: string): ITasteProfileOverview {
  const tasteProfile = readTasteProfile(dataDirOverride);
  return {
    tasteProfile: tasteProfile,
    sectionUploadReports: resolveTasteProfileUploadReports(tasteProfile, readTasteUploadState(dataDirOverride)),
    effectSummary: summarizeLocalTasteEffect(tasteProfile, new Date(), dataDirOverride),
    viewPath: getTasteProfileViewPath(dataDirOverride),
  };
}

// A folded section keeps every lesson, so evidence gives way first when the fold runs over an allowance.
function foldAndFitTasteSection(
  storedSection: ITasteSection | null,
  rebuiltSection: ITasteSection,
  retiredPreferenceIds: readonly string[],
): ITasteSection {
  return trimSectionEvidenceToAllowances(foldTasteSection(storedSection, rebuiltSection, retiredPreferenceIds));
}

/**
 * Fold each named section into the stored one, as a write would, without writing: what a build learned before is
 * kept unless its id is retired.
 * @param sectionUpdate - Sections a build wrote.
 * @param retiredPreferenceIds - Ids of stored preferences the build removed on purpose.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The sections as they would be stored.
 */
export function foldIntoLocalTasteProfile(
  sectionUpdate: ITasteProfileSectionUpdate,
  retiredPreferenceIds: readonly string[] = [],
  dataDirOverride?: string,
): ITasteProfileSectionUpdate {
  const storedProfile = readTasteProfile(dataDirOverride);
  return {
    ...(sectionUpdate.userSection === undefined
      ? {}
      : { userSection: foldAndFitTasteSection(storedProfile.userSection, sectionUpdate.userSection, retiredPreferenceIds) }),
    ...(sectionUpdate.projectSections === undefined
      ? {}
      : {
          projectSections: Object.fromEntries(
            Object.entries(sectionUpdate.projectSections).map(([projectId, projectSection]) => [
              projectId,
              foldAndFitTasteSection(storedProfile.projectSections[projectId] ?? null, projectSection, retiredPreferenceIds),
            ]),
          ),
        }),
  };
}

/**
 * Fold the named sections into the stored ones, keep the others, then re-render `profile.md`. A stored preference
 * the update leaves out is kept, and one it repeats keeps its support, unless its id is retired.
 * @param sectionUpdate - Sections a build wrote.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param retiredPreferenceIds - Ids of stored preferences removed on purpose: deleted by the user, overturned by
 *   newer signals, merged into another preference, or trimmed to fit an allowance.
 * @returns The profile as written.
 */
export function setLocalTasteProfileSections(
  sectionUpdate: ITasteProfileSectionUpdate,
  dataDirOverride?: string,
  retiredPreferenceIds: readonly string[] = [],
): ITasteProfile {
  const writtenProfile = writeTasteProfileSections(
    foldIntoLocalTasteProfile(sectionUpdate, retiredPreferenceIds, dataDirOverride),
    dataDirOverride,
  );
  renderTasteProfileViewFile(writtenProfile, dataDirOverride);
  return writtenProfile;
}

/**
 * Record that a consumer applied some preferences, then re-render `profile.md`.
 * @param applicationReport - The preference ids, the consumer, what came of it and the work's reference.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns How many were recorded and which ids the profile does not hold.
 */
export function recordLocalTasteApplication(
  applicationReport: ITasteApplicationReport,
  dataDirOverride?: string,
): ITasteApplicationRecordResult {
  const tasteProfile = readTasteProfile(dataDirOverride);
  const recordResult = recordTasteApplicationReport(applicationReport, tasteProfile, dataDirOverride);
  renderTasteProfileViewFile(tasteProfile, dataDirOverride);
  return recordResult;
}

/**
 * Whether a comparison run's dated report exists on this machine, so a recorded comparison always links to one.
 * @param reportPath - Absolute path of the report the run wrote.
 * @returns True when the file exists.
 */
export function isTasteComparisonReportPresent(reportPath: string): boolean {
  return fs.existsSync(reportPath) && fs.statSync(reportPath).isFile();
}

/**
 * Record one comparison run's results, then re-render `profile.md`.
 * @param comparisonResults - One result per compared preference.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The effect summary after recording.
 */
export function recordLocalTasteComparison(
  comparisonResults: readonly ITasteComparisonResult[],
  dataDirOverride?: string,
): ITasteEffectSummary {
  recordTasteComparisonResults(comparisonResults, dataDirOverride);
  const tasteProfile = readTasteProfile(dataDirOverride);
  renderTasteProfileViewFile(tasteProfile, dataDirOverride);
  return summarizeLocalTasteEffect(tasteProfile, new Date(), dataDirOverride);
}

/**
 * Record every section of an uploaded screened profile, then re-render `profile.md`.
 * @param screenedProfile - The screened profile the backend accepted.
 * @param uploadedAt - ISO-8601 upload time.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param heldBackDisciplines - Disciplines whose preferences the backend refused and were not sent.
 */
export function recordTasteProfileUploadAndRender(
  screenedProfile: ITasteProfile,
  uploadedAt: string,
  dataDirOverride?: string,
  heldBackDisciplines: readonly TasteDiscipline[] = [],
): void {
  recordTasteSectionUploads(
    buildTasteSectionUploadStates(screenedProfile, uploadedAt, heldBackDisciplines),
    dataDirOverride,
  );
  renderTasteProfileViewFile(readTasteProfile(dataDirOverride), dataDirOverride);
}

/**
 * Clear the whole local profile with `profile.md`, the upload state and the effect journals, or only one project's section,
 * re-rendering `profile.md` for what remains.
 * @param projectId - When given, only this project's section is removed.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The profile left on disk (empty after a full clear).
 */
export function clearLocalTasteProfile(projectId?: string, dataDirOverride?: string): ITasteProfile {
  const remainingProfile = clearTasteProfile(projectId, dataDirOverride);
  if (projectId === undefined) {
    clearTasteUploadState(dataDirOverride);
    clearTasteEffectJournals(dataDirOverride);
    fs.rmSync(getTasteProfileViewPath(dataDirOverride), { force: true });
    return remainingProfile;
  }
  renderTasteProfileViewFile(remainingProfile, dataDirOverride);
  return remainingProfile;
}