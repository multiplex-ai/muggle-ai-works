/**
 * Composes the taste profile store, the upload state store and the readable renderer: every change to the
 * profile or its upload state re-renders `profile.md`, which is never read back.
 */

import * as fs from "fs";
import * as path from "path";

import { resolvePreferences } from "../preferences-service.js";
import { PreferenceKey } from "../preferences-types.js";
import { clearTasteEffectJournals, rekeyTasteEffectRecords } from "./effect/taste-effect-store.js";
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
import { clearTasteBuildOverflow, readTasteBuildOverflow, recordTasteBuildOverflow } from "./taste-build-overflow-store.js";
import { joinTasteProfile } from "./taste-context-join.js";
import { findNamedSectionContext, listNamedTasteSections } from "./taste-named-sections.js";
import { getTasteProfileViewPath } from "./taste-paths.js";
import { foldTasteProfileSections } from "./taste-preference-fold.js";
import { describeBudgetViolations, findOverBudgetSections } from "./taste-profile-budget.js";
import { clearTasteProfile, readStoredTaste, writeTasteProfileSections } from "./taste-profile-store.js";
import { isTasteChatUploadAllowed } from "./taste-profile-upload-gate.js";
import { renderTasteProfileView } from "./taste-profile-view-renderer.js";
import { findSectionWordingFaults } from "./taste-row-wording.js";
import { resolveTasteSignalRefs } from "./taste-signal-journal.js";
import { clearTasteUploadState, readTasteUploadState, recordTasteSectionUploads } from "./taste-upload-state-store.js";
import { buildTasteSectionUploadStates, resolveTasteProfileUploadReports } from "./taste-upload-status.js";
import { TASTE_NO_PREFERENCE_RETIREMENT, TASTE_SECTION_CHARACTER_BUDGET } from "./constants.js";
import {
  TasteProfileWriteError,
  type ITasteJoinedPreference,
  type ITastePreferenceRetirement,
  type ITasteProfile,
  type ITasteProfileOverview,
  type ITasteProfileSectionUpdate,
  type ITasteProfileWritePlan,
  type ITasteProfileWriteRefusal,
  type ITasteResolvedContext,
  type ITasteStoredProfile,
  type ITasteUploadedPreference,
  type TasteDiscipline,
} from "./types.js";

function isLocalTasteChatUploadAllowed(dataDirOverride?: string): boolean {
  return isTasteChatUploadAllowed(resolvePreferences(dataDirOverride)[PreferenceKey.TasteChatUpload]);
}

function renderTasteProfileViewFile(storedTaste: ITasteStoredProfile, dataDirOverride?: string): void {
  const joinedProfile = joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext);
  const sectionUploadReports = resolveTasteProfileUploadReports(
    joinedProfile,
    readTasteUploadState(dataDirOverride),
    isLocalTasteChatUploadAllowed(dataDirOverride),
  );
  const effectSummary = summarizeLocalTasteEffect(storedTaste.tasteProfile, new Date(), dataDirOverride);
  const viewPath = getTasteProfileViewPath(dataDirOverride);
  fs.mkdirSync(path.dirname(viewPath), { recursive: true });
  fs.writeFileSync(
    viewPath,
    renderTasteProfileView(joinedProfile, sectionUploadReports, effectSummary, readTasteBuildOverflow(dataDirOverride)),
    "utf-8",
  );
}

/**
 * Read the local profile's rows.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The stored rows with every discipline resolved; empty when none is stored.
 */
export function readLocalTasteProfile(dataDirOverride?: string): ITasteProfile {
  return readStoredTaste(dataDirOverride).tasteProfile;
}

/**
 * Read the local profile with each row joined with its context entry, as the upload screens it.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The joined profile; empty when none is stored.
 */
export function readLocalJoinedTasteProfile(dataDirOverride?: string): ITasteProfile<ITasteJoinedPreference> {
  const storedTaste = readStoredTaste(dataDirOverride);
  return joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext);
}

/**
 * The local profile with its context, each section's upload status, its effect, the last build that did not fit,
 * and the readable copy's path.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The overview.
 */
export function getLocalTasteProfileOverview(dataDirOverride?: string): ITasteProfileOverview {
  const storedTaste = readStoredTaste(dataDirOverride);
  const buildOverflow = readTasteBuildOverflow(dataDirOverride);
  return {
    tasteProfile: storedTaste.tasteProfile,
    tasteContext: storedTaste.tasteContext,
    sectionUploadReports: resolveTasteProfileUploadReports(
      joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext),
      readTasteUploadState(dataDirOverride),
      isLocalTasteChatUploadAllowed(dataDirOverride),
    ),
    effectSummary: summarizeLocalTasteEffect(storedTaste.tasteProfile, new Date(), dataDirOverride),
    ...(buildOverflow === undefined ? {} : { buildOverflow: buildOverflow }),
    viewPath: getTasteProfileViewPath(dataDirOverride),
  };
}

/**
 * The context entries of some rows, each with the journaled signals it names when asked for. A row id found in several
 * sections is resolved in each.
 * @param preferenceIds - The rows to resolve.
 * @param isSignalsIncluded - Whether to look up each referenced signal in the journal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns Entries keyed by section name (`user` or project id), then by row id; ids no section holds are left out.
 */
export function resolveLocalTasteContext(
  preferenceIds: readonly string[],
  isSignalsIncluded: boolean,
  dataDirOverride?: string,
): Record<string, Record<string, ITasteResolvedContext>> {
  const storedTaste = readStoredTaste(dataDirOverride);
  const requestedIds = new Set(preferenceIds);
  return Object.fromEntries(
    listNamedTasteSections(storedTaste.tasteProfile).flatMap(([sectionName]) => {
      const sectionContext = findNamedSectionContext(storedTaste.tasteContext, sectionName);
      const resolvedEntries = Object.values(sectionContext)
        .filter((contextEntry) => requestedIds.has(contextEntry.preferenceId))
        .map((contextEntry): [string, ITasteResolvedContext] => [
          contextEntry.preferenceId,
          {
            entry: contextEntry,
            ...(isSignalsIncluded ? { signals: resolveTasteSignalRefs(contextEntry.signalRefs, dataDirOverride) } : {}),
          },
        ]);
      return resolvedEntries.length === 0 ? [] : [[sectionName, Object.fromEntries(resolvedEntries)]];
    }),
  );
}

/**
 * Fold the sections a build wrote into the stored ones, as a write would, and find everything that refuses the write:
 * refused merges and rows, written rows that miss the wording bar, and allowances still over the budget.
 * @param sectionUpdate - Sections a build wrote, each preference with its context fields.
 * @param preferenceRetirement - Ids the build retired and merged on purpose.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The plan; nothing is written.
 */
export function planLocalTasteProfileWrite(
  sectionUpdate: ITasteProfileSectionUpdate<ITasteJoinedPreference>,
  preferenceRetirement: ITastePreferenceRetirement = TASTE_NO_PREFERENCE_RETIREMENT,
  dataDirOverride?: string,
): ITasteProfileWritePlan {
  const storedTaste = readStoredTaste(dataDirOverride);
  const foldResult = foldTasteProfileSections(
    joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext),
    sectionUpdate,
    preferenceRetirement,
  );
  return {
    foldResult: foldResult,
    wordingFaults: listNamedTasteSections(sectionUpdate).flatMap(([sectionName, writtenSection]) =>
      findSectionWordingFaults(sectionName, writtenSection),
    ),
    overBudgetSections: findOverBudgetSections(foldResult.foldedSections),
  };
}

/**
 * Why a planned write must not be stored, first refused merges and rows, then rows off the wording bar, then
 * allowances over the budget.
 * @param writePlan - A plan from {@link planLocalTasteProfileWrite}.
 * @returns The refusal to answer with, or undefined when the plan may be stored.
 */
export function describeTasteWriteRefusal(writePlan: ITasteProfileWritePlan): ITasteProfileWriteRefusal | undefined {
  if (writePlan.foldResult.refusals.length > 0) {
    return {
      error: TasteProfileWriteError.FoldRefused,
      message:
        "Nothing was written. A merge may not cross discipline, subject or chat backing, must name a stored preference and a survivor, and the write must not also send the merged id; a new preference needs evidence.",
      refusals: writePlan.foldResult.refusals,
    };
  }
  if (writePlan.wordingFaults.length > 0) {
    return {
      error: TasteProfileWriteError.Wording,
      message: "Nothing was written. Reword each named row to the wording bar and write again.",
      wordingFaults: writePlan.wordingFaults,
    };
  }
  if (writePlan.overBudgetSections.length > 0) {
    return {
      error: TasteProfileWriteError.OverBudget,
      message: `Over the ${TASTE_SECTION_CHARACTER_BUDGET}-character allowance of rules and scopes once folded into the stored sections: ${describeBudgetViolations(writePlan.overBudgetSections)}. Nothing was written; converge overlapping rows with mergedPreferences and write again. If every allowed merge is made and it still does not fit, stop: the stored profile stands and the overflow is recorded for the readable view.`,
      overBudgetSections: writePlan.overBudgetSections,
    };
  }
  return undefined;
}

/**
 * Store a planned write: rows and context entries together, then clear the record of a build that did not fit, move
 * each merged id's effect records to its survivor, and re-render `profile.md`. Every time the write stamps, and each
 * rekeyed application's `updatedAt`, is the same instant.
 * @param writePlan - A plan from {@link planLocalTasteProfileWrite} with no refusal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The rows and entries as written.
 */
export function commitLocalTasteProfileWrite(writePlan: ITasteProfileWritePlan, dataDirOverride?: string): ITasteStoredProfile {
  const writtenAt = new Date().toISOString();
  const writtenTaste = writeTasteProfileSections(writePlan.foldResult.foldedSections, dataDirOverride, writtenAt);
  clearTasteBuildOverflow(dataDirOverride);
  rekeyTasteEffectRecords(
    new Map(
      writePlan.foldResult.convergences.flatMap((convergence) =>
        convergence.absorbed.map((absorbedPreference): [string, string] => [absorbedPreference.id, convergence.survivorId]),
      ),
    ),
    writtenAt,
    dataDirOverride,
  );
  renderTasteProfileViewFile(writtenTaste, dataDirOverride);
  return writtenTaste;
}

/**
 * Record that a build could not fit an allowance after every merge, then re-render `profile.md` so the view names it.
 * The stored profile is untouched.
 * @param writePlan - The refused plan.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 */
export function recordLocalTasteBuildOverflow(writePlan: ITasteProfileWritePlan, dataDirOverride?: string): void {
  recordTasteBuildOverflow(writePlan.overBudgetSections, new Date().toISOString(), dataDirOverride);
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
}

/**
 * Fold the named sections into the stored ones, keep the others, then re-render `profile.md`. A stored preference
 * the update leaves out is kept, and one it repeats keeps its support, unless its id is retired or merged.
 * @param sectionUpdate - Sections a build wrote, each preference with its context fields.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param preferenceRetirement - Ids removed on purpose: retired outright, or merged into another preference.
 * @returns The rows and entries as written.
 * @throws Error naming each refused merge or row; nothing is written then.
 */
export function setLocalTasteProfileSections(
  sectionUpdate: ITasteProfileSectionUpdate<ITasteJoinedPreference>,
  dataDirOverride?: string,
  preferenceRetirement: ITastePreferenceRetirement = TASTE_NO_PREFERENCE_RETIREMENT,
): ITasteStoredProfile {
  const writePlan = planLocalTasteProfileWrite(sectionUpdate, preferenceRetirement, dataDirOverride);
  if (writePlan.foldResult.refusals.length > 0) {
    throw new Error(
      `Refused to write the taste profile: ${writePlan.foldResult.refusals
        .map((refusal) => `${refusal.reason} (${refusal.preferenceRef})`)
        .join("; ")}`,
    );
  }
  return commitLocalTasteProfileWrite(writePlan, dataDirOverride);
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
  const storedTaste = readStoredTaste(dataDirOverride);
  const recordResult = recordTasteApplicationReport(applicationReport, storedTaste.tasteProfile, dataDirOverride);
  renderTasteProfileViewFile(storedTaste, dataDirOverride);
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
  const storedTaste = readStoredTaste(dataDirOverride);
  renderTasteProfileViewFile(storedTaste, dataDirOverride);
  return summarizeLocalTasteEffect(storedTaste.tasteProfile, new Date(), dataDirOverride);
}

/**
 * Record every section of an uploaded screened profile, then re-render `profile.md`.
 * @param screenedProfile - The screened profile the backend accepted.
 * @param uploadedAt - ISO-8601 upload time on this machine, for a section the backend returned no receipt time for.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param heldBackDisciplines - Disciplines whose preferences the backend refused and were not sent.
 * @param serverUploadedAtBySection - The backend's receipt time per section, keyed by `user` or project id.
 */
export function recordTasteProfileUploadAndRender(
  screenedProfile: ITasteProfile<ITasteUploadedPreference>,
  uploadedAt: string,
  dataDirOverride?: string,
  heldBackDisciplines: readonly TasteDiscipline[] = [],
  serverUploadedAtBySection: Readonly<Record<string, string>> = {},
): void {
  recordTasteSectionUploads(
    buildTasteSectionUploadStates(screenedProfile, uploadedAt, heldBackDisciplines, serverUploadedAtBySection),
    dataDirOverride,
  );
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
}

/**
 * Clear the whole local profile with its context, `profile.md`, the upload state, the record of a build that did not
 * fit and the effect journals, or only one project's section and its entries, re-rendering `profile.md` for what remains.
 * @param projectId - When given, only this project's section is removed.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The profile left on disk (empty after a full clear).
 */
export function clearLocalTasteProfile(projectId?: string, dataDirOverride?: string): ITasteProfile {
  const remainingProfile = clearTasteProfile(projectId, dataDirOverride);
  if (projectId === undefined) {
    clearTasteUploadState(dataDirOverride);
    clearTasteBuildOverflow(dataDirOverride);
    clearTasteEffectJournals(dataDirOverride);
    fs.rmSync(getTasteProfileViewPath(dataDirOverride), { force: true });
    return remainingProfile;
  }
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
  return remainingProfile;
}