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
import { toCanonicalJson } from "./taste-canonical-json.js";
import { buildSignalRefKey, isChatBackedJoinedPreference, joinTasteProfile } from "./taste-context-join.js";
import {
  createTasteCustomDisciplineId,
  findMatchingTasteDisciplineName,
  isKnownTasteDiscipline,
  sortTasteCustomDisciplines,
} from "./taste-custom-discipline.js";
import { readTasteCustomDisciplineFile, writeTasteCustomDisciplineFile } from "./taste-custom-discipline-store.js";
import { removeSectionDisciplinePreferences } from "./taste-discipline-filter.js";
import { advanceTasteFoldPoints, listNewTasteSignals, resolveTasteFoldPoints } from "./taste-fold-point.js";
import { clearTasteFoldState, readTasteFoldState, writeTasteFoldState } from "./taste-fold-state-store.js";
import { findNamedSectionContext, listNamedTasteSections } from "./taste-named-sections.js";
import { getTasteProfileViewPath } from "./taste-paths.js";
import { foldTasteProfileSections } from "./taste-preference-fold.js";
import { describeBudgetViolations, findOverBudgetSections } from "./taste-profile-budget.js";
import { clearTasteProfile, readStoredTaste, writeTasteProfileSections } from "./taste-profile-store.js";
import { isTasteChatUploadAllowed } from "./taste-profile-upload-gate.js";
import { renderTasteProfileView } from "./taste-profile-view-renderer.js";
import { findSectionWordingFaults } from "./taste-row-wording.js";
import { listTasteSignals, resolveTasteSignalRefs, selectTasteSignalPage } from "./taste-signal-journal.js";
import {
  canonicalizePreferenceSignalRefs,
  canonicalizeTasteSignalRefs,
  findUnknownTasteSignalIds,
  indexTasteSignals,
} from "./taste-support-derivation.js";
import { clearTasteUploadState, readTasteUploadState, recordTasteSectionUploads } from "./taste-upload-state-store.js";
import { buildTasteSectionUploadStates, resolveTasteProfileUploadReports } from "./taste-upload-status.js";
import { TASTE_NO_PREFERENCE_RETIREMENT, TASTE_SECTION_CHARACTER_BUDGET } from "./constants.js";
import {
  TasteCustomDisciplineRefusalReason,
  TasteProfileWriteError,
  type ITasteCustomDiscipline,
  type ITasteCustomDisciplineChange,
  type ITasteCustomDisciplineEdit,
  type ITasteCustomDisciplineFile,
  type ITasteFoldBasis,
  type ITasteJoinedPreference,
  type ITastePreferenceRetirement,
  type ITasteProfile,
  type ITasteProfileOverview,
  type ITasteProfileSectionUpdate,
  type ITasteProfileWrite,
  type ITasteProfileWritePlan,
  type ITasteProfileWriteRefusal,
  type ITasteResolvedContext,
  type ITasteSection,
  type ITasteSignal,
  type ITasteSignalIndex,
  type ITasteSignalListFilter,
  type ITasteSignalRef,
  type ITasteStoredProfile,
  type ITasteUploadedPreference,
  type ITasteWrittenPreference,
  type ITasteWrittenSection,
  type TasteDisciplineId,
  type TasteFoldPoints,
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
  const effectSummary = summarizeLocalTasteEffect(storedTaste.tasteProfile, new Date(), dataDirOverride, storedTaste.tasteContext);
  const viewPath = getTasteProfileViewPath(dataDirOverride);
  fs.mkdirSync(path.dirname(viewPath), { recursive: true });
  fs.writeFileSync(
    viewPath,
    renderTasteProfileView(
      joinedProfile,
      sectionUploadReports,
      effectSummary,
      readTasteBuildOverflow(dataDirOverride),
      readTasteCustomDisciplineFile(dataDirOverride).customDisciplines,
    ),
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
 * The local profile with its context, the custom disciplines, each section's upload status, its effect, the last build
 * that did not fit, and the readable copy's path.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The overview.
 */
export function getLocalTasteProfileOverview(dataDirOverride?: string): ITasteProfileOverview {
  const storedTaste = readStoredTaste(dataDirOverride);
  const buildOverflow = readTasteBuildOverflow(dataDirOverride);
  return {
    tasteProfile: storedTaste.tasteProfile,
    tasteContext: storedTaste.tasteContext,
    customDisciplines: listLocalTasteCustomDisciplines(dataDirOverride),
    sectionUploadReports: resolveTasteProfileUploadReports(
      joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext),
      readTasteUploadState(dataDirOverride),
      isLocalTasteChatUploadAllowed(dataDirOverride),
    ),
    effectSummary: summarizeLocalTasteEffect(storedTaste.tasteProfile, new Date(), dataDirOverride, storedTaste.tasteContext),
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

function canonicalizeProfileSignalRefs(
  joinedProfile: ITasteProfile<ITasteJoinedPreference>,
  signalIndex: ITasteSignalIndex,
): ITasteProfile<ITasteJoinedPreference> {
  const canonicalizeSection = (joinedSection: ITasteSection<ITasteJoinedPreference>): ITasteSection<ITasteJoinedPreference> => ({
    ...joinedSection,
    preferences: joinedSection.preferences.map((preference) => canonicalizePreferenceSignalRefs(preference, signalIndex)),
  });
  return {
    ...joinedProfile,
    userSection: joinedProfile.userSection === null ? null : canonicalizeSection(joinedProfile.userSection),
    projectSections: Object.fromEntries(
      Object.entries(joinedProfile.projectSections).map(([projectId, projectSection]) => [projectId, canonicalizeSection(projectSection)]),
    ),
  };
}

function collectSignalRefKeys(tasteProfile: ITasteProfile<ITasteJoinedPreference>): Set<string> {
  return new Set(
    listNamedTasteSections(tasteProfile).flatMap(([, tasteSection]) =>
      tasteSection.preferences.flatMap((preference) => (preference.signalRefs ?? []).map(buildSignalRefKey)),
    ),
  );
}

// The journal, the stored profile and the fold state are read once, so the read and the write agree on what is new.
function readTasteFoldBasis(dataDirOverride: string | undefined): ITasteFoldBasis {
  const storedTaste = readStoredTaste(dataDirOverride);
  const journaledSignals = listTasteSignals({}, dataDirOverride);
  const signalIndex = indexTasteSignals(journaledSignals);
  const storedProfile = canonicalizeProfileSignalRefs(joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext), signalIndex);
  const storedSignalRefKeys = collectSignalRefKeys(storedProfile);
  const foldPoints = resolveTasteFoldPoints(readTasteFoldState(dataDirOverride), storedTaste.tasteProfile);
  const hasChatBackedPreference = listNamedTasteSections(storedProfile).some(([, tasteSection]) =>
    tasteSection.preferences.some(isChatBackedJoinedPreference),
  );
  return {
    storedProfile: storedProfile,
    signalIndex: signalIndex,
    storedSignalRefKeys: storedSignalRefKeys,
    foldPoints: foldPoints,
    newSignals: listNewTasteSignals(journaledSignals, foldPoints, storedSignalRefKeys, hasChatBackedPreference),
  };
}

/**
 * The journal's signals no build has accounted for: arrived after their section's fold point and referenced by no
 * stored preference, every unreferenced chat signal included while no stored preference is chat-backed.
 * @param listFilter - Optional project, kind, newest-N and skip-newest narrowing, applied to the new signals.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The new signals, oldest first by recorded time.
 */
export function listNewLocalTasteSignals(listFilter: ITasteSignalListFilter = {}, dataDirOverride?: string): ITasteSignal[] {
  return selectTasteSignalPage(readTasteFoldBasis(dataDirOverride).newSignals, listFilter);
}

function toWrittenSectionUpdate(
  profileWrite: ITasteProfileWrite,
  signalIndex: ITasteSignalIndex,
  writtenAt: string,
): ITasteProfileSectionUpdate<ITasteWrittenPreference> {
  const toSection = (writtenSection: ITasteWrittenSection): ITasteSection<ITasteWrittenPreference> => ({
    preferences: writtenSection.preferences.map((preference) => canonicalizePreferenceSignalRefs(preference, signalIndex)),
    distilledAt: writtenAt,
  });
  return {
    ...(profileWrite.userSection === undefined ? {} : { userSection: toSection(profileWrite.userSection) }),
    ...(profileWrite.projectSections === undefined
      ? {}
      : {
          projectSections: Object.fromEntries(
            Object.entries(profileWrite.projectSections).map(([projectId, projectSection]) => [projectId, toSection(projectSection)]),
          ),
        }),
  };
}

function listWrittenSignalRefs(profileWrite: ITasteProfileWrite): ITasteSignalRef[] {
  return [
    ...[profileWrite.userSection, ...Object.values(profileWrite.projectSections ?? {})].flatMap((writtenSection) =>
      (writtenSection?.preferences ?? []).flatMap((preference) => preference.signalRefs ?? []),
    ),
    ...(profileWrite.setAsideSignals ?? []),
  ];
}

/**
 * Fold the sections a build wrote into the stored ones, as a write would, and find everything that refuses the write:
 * references naming a signal the journal does not hold, written rows naming an undefined custom discipline, refused
 * merges and rows, named sections that would keep a preference without a subject, written rows that miss the wording
 * bar, and allowances still over the budget. Every preference of a named section, re-sent or not, has its support
 * derived from the journaled signals it references; each section's fold point advances through the longest run of its
 * new signals, in arrival order, that the write references or sets aside; and the sections' distilled time is the
 * write's own.
 * @param profileWrite - Sections a build wrote, each preference with its context fields, and the signals it set aside.
 * @param preferenceRetirement - Ids the build retired and merged on purpose.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The plan; nothing is written.
 */
export function planLocalTasteProfileWrite(
  profileWrite: ITasteProfileWrite,
  preferenceRetirement: ITastePreferenceRetirement = TASTE_NO_PREFERENCE_RETIREMENT,
  dataDirOverride?: string,
): ITasteProfileWritePlan {
  const writtenAt = new Date().toISOString();
  const foldBasis = readTasteFoldBasis(dataDirOverride);
  const sectionUpdate = toWrittenSectionUpdate(profileWrite, foldBasis.signalIndex, writtenAt);
  const foldResult = foldTasteProfileSections(foldBasis.storedProfile, sectionUpdate, preferenceRetirement, foldBasis.signalIndex);
  const writtenProfile: ITasteProfile<ITasteJoinedPreference> = {
    userSection: foldResult.foldedSections.userSection ?? foldBasis.storedProfile.userSection,
    projectSections: { ...foldBasis.storedProfile.projectSections, ...(foldResult.foldedSections.projectSections ?? {}) },
  };
  const accountedSignalKeys = new Set([
    ...collectSignalRefKeys(writtenProfile),
    ...canonicalizeTasteSignalRefs(profileWrite.setAsideSignals ?? [], foldBasis.signalIndex).map(buildSignalRefKey),
  ]);
  const customDisciplines = readTasteCustomDisciplineFile(dataDirOverride).customDisciplines;
  return {
    foldResult: foldResult,
    foldPoints: advanceTasteFoldPoints(foldBasis.newSignals, foldBasis.foldPoints, accountedSignalKeys),
    writtenAt: writtenAt,
    unknownSignalIds: findUnknownTasteSignalIds(listWrittenSignalRefs(profileWrite), foldBasis.signalIndex, foldBasis.storedSignalRefKeys),
    unknownDisciplineIds: [
      ...new Set(
        listNamedTasteSections(sectionUpdate).flatMap(([, writtenSection]) =>
          writtenSection.preferences
            .map((preference) => preference.discipline)
            .filter((disciplineId) => !isKnownTasteDiscipline(disciplineId, customDisciplines)),
        ),
      ),
    ],
    missingSubjectPreferenceIds: listNamedTasteSections(foldResult.foldedSections).flatMap(([, foldedSection]) =>
      foldedSection.preferences
        .filter((preference) => preference.subject === undefined)
        .map((preference) => preference.id ?? preference.statement),
    ),
    wordingFaults: listNamedTasteSections(sectionUpdate).flatMap(([sectionName, writtenSection]) =>
      findSectionWordingFaults(sectionName, writtenSection),
    ),
    overBudgetSections: findOverBudgetSections(foldResult.foldedSections),
  };
}

/**
 * Why a planned write must not be stored, first references naming a signal the journal does not hold, then rows naming
 * an undefined custom discipline, then refused merges and rows, then preferences left without a subject, then rows off
 * the wording bar, then allowances over the budget.
 * @param writePlan - A plan from {@link planLocalTasteProfileWrite}.
 * @returns The refusal to answer with, or undefined when the plan may be stored.
 */
export function describeTasteWriteRefusal(writePlan: ITasteProfileWritePlan): ITasteProfileWriteRefusal | undefined {
  if (writePlan.unknownSignalIds.length > 0) {
    return {
      error: TasteProfileWriteError.UnknownSignal,
      message:
        "Nothing was written. The journal holds no signal with each named id; cite only ids muggle-local-taste-signal-list returned, in signalRefs and setAsideSignals, and write again.",
      unknownSignalIds: writePlan.unknownSignalIds,
    };
  }
  if (writePlan.unknownDisciplineIds.length > 0) {
    return {
      error: TasteProfileWriteError.UnknownDiscipline,
      message:
        "Nothing was written. Each named custom discipline id has no definition; file those preferences under a defined discipline, or define it first with muggle-local-taste-discipline-create.",
      unknownDisciplineIds: writePlan.unknownDisciplineIds,
    };
  }
  if (writePlan.foldResult.refusals.length > 0) {
    return {
      error: TasteProfileWriteError.FoldRefused,
      message:
        "Nothing was written. A merge may not cross discipline, subject or chat backing, must name a stored preference and a survivor, and the write must not also send the merged id; a new preference needs evidence.",
      refusals: writePlan.foldResult.refusals,
    };
  }
  if (writePlan.missingSubjectPreferenceIds.length > 0) {
    return {
      error: TasteProfileWriteError.MissingSubject,
      message:
        "Nothing was written. Each named preference has no subject; send it again, under its id, with subject Product, Writing or WayOfWorking, and write again.",
      missingSubjectPreferenceIds: writePlan.missingSubjectPreferenceIds,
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

function storeTasteFoldPoints(foldPoints: TasteFoldPoints, writtenAt: string, dataDirOverride: string | undefined): void {
  const storedState = readTasteFoldState(dataDirOverride);
  const isChanged = storedState === undefined || toCanonicalJson(storedState.foldPoints) !== toCanonicalJson(foldPoints);
  writeTasteFoldState(
    {
      createdAt: storedState?.createdAt ?? writtenAt,
      updatedAt: isChanged ? writtenAt : (storedState?.updatedAt ?? writtenAt),
      foldPoints: foldPoints,
    },
    dataDirOverride,
  );
}

/**
 * Store a planned write: rows and context entries together and the fold points after it, then clear the record of a
 * build that did not fit, move each merged id's effect records to its survivor, and re-render `profile.md`. Every time
 * the write stamps, and each rekeyed application's `updatedAt`, is the plan's single clock reading.
 * @param writePlan - A plan from {@link planLocalTasteProfileWrite} with no refusal.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The rows and entries as written.
 */
export function commitLocalTasteProfileWrite(writePlan: ITasteProfileWritePlan, dataDirOverride?: string): ITasteStoredProfile {
  const writtenAt = writePlan.writtenAt;
  const writtenTaste = writeTasteProfileSections(writePlan.foldResult.foldedSections, dataDirOverride, writtenAt);
  storeTasteFoldPoints(writePlan.foldPoints, writtenAt, dataDirOverride);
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
  recordTasteBuildOverflow(writePlan.overBudgetSections, writePlan.writtenAt, dataDirOverride);
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
}

/**
 * Fold the named sections into the stored ones, keep the others, then re-render `profile.md`. A stored preference
 * the write leaves out is kept, and one it repeats keeps its support, unless its id is retired or merged.
 * @param profileWrite - Sections a build wrote, each preference with its context fields, and the signals it set aside.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param preferenceRetirement - Ids removed on purpose: retired outright, or merged into another preference.
 * @returns The rows and entries as written.
 * @throws Error naming each refused merge or row; nothing is written then.
 */
export function setLocalTasteProfileSections(
  profileWrite: ITasteProfileWrite,
  dataDirOverride?: string,
  preferenceRetirement: ITastePreferenceRetirement = TASTE_NO_PREFERENCE_RETIREMENT,
): ITasteStoredProfile {
  const writePlan = planLocalTasteProfileWrite(profileWrite, preferenceRetirement, dataDirOverride);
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
 * The user's custom disciplines.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The definitions in name order; empty when none is defined.
 */
export function listLocalTasteCustomDisciplines(dataDirOverride?: string): ITasteCustomDiscipline[] {
  return sortTasteCustomDisciplines(readTasteCustomDisciplineFile(dataDirOverride).customDisciplines);
}

function describeDuplicateName(proposedName: string, matchingName: string): ITasteCustomDisciplineChange {
  return {
    refusalReason: TasteCustomDisciplineRefusalReason.DuplicateName,
    message: `"${proposedName}" matches the existing discipline "${matchingName}", ignoring case. Nothing was stored; pick another name.`,
  };
}

function describeUnknownDiscipline(disciplineId: string): ITasteCustomDisciplineChange {
  return {
    refusalReason: TasteCustomDisciplineRefusalReason.UnknownDiscipline,
    message: `No custom discipline has the id ${disciplineId}. Nothing was changed.`,
  };
}

function storeCustomDisciplines(
  storedFile: ITasteCustomDisciplineFile,
  customDisciplines: ITasteCustomDiscipline[],
  writtenAt: string,
  dataDirOverride: string | undefined,
): void {
  writeTasteCustomDisciplineFile(
    { createdAt: storedFile.createdAt ?? writtenAt, updatedAt: writtenAt, customDisciplines: customDisciplines },
    dataDirOverride,
  );
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
}

/**
 * Define a custom discipline, then re-render `profile.md`. Starts no build.
 * @param name - What the user calls the work; refused when it matches a built-in or custom discipline's name, ignoring case.
 * @param coversLine - What the work is about.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The new definition, or the refusal; nothing is stored on a refusal.
 */
export function createLocalTasteCustomDiscipline(
  name: string,
  coversLine: string,
  dataDirOverride?: string,
): ITasteCustomDisciplineChange {
  const storedFile = readTasteCustomDisciplineFile(dataDirOverride);
  const matchingName = findMatchingTasteDisciplineName(name, storedFile.customDisciplines);
  if (matchingName !== undefined) {
    return describeDuplicateName(name, matchingName);
  }
  const createdAt = new Date().toISOString();
  const customDiscipline: ITasteCustomDiscipline = {
    id: createTasteCustomDisciplineId(new Set(storedFile.customDisciplines.map((storedDiscipline) => storedDiscipline.id))),
    name: name,
    coversLine: coversLine,
    createdAt: createdAt,
    updatedAt: createdAt,
  };
  storeCustomDisciplines(storedFile, [...storedFile.customDisciplines, customDiscipline], createdAt, dataDirOverride);
  return { customDiscipline: customDiscipline };
}

/**
 * Rename a custom discipline or give it a new covers line, then re-render `profile.md`. Its identifier and preferences
 * stay; `updatedAt` moves only when a field changes.
 * @param disciplineId - The custom discipline's identifier.
 * @param disciplineEdit - The new name, covers line or both.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The definition as stored, or the refusal; nothing is stored on a refusal.
 */
export function editLocalTasteCustomDiscipline(
  disciplineId: string,
  disciplineEdit: ITasteCustomDisciplineEdit,
  dataDirOverride?: string,
): ITasteCustomDisciplineChange {
  const storedFile = readTasteCustomDisciplineFile(dataDirOverride);
  const storedDiscipline = storedFile.customDisciplines.find((customDiscipline) => customDiscipline.id === disciplineId);
  if (storedDiscipline === undefined) {
    return describeUnknownDiscipline(disciplineId);
  }
  const editedName = disciplineEdit.name ?? storedDiscipline.name;
  const editedCoversLine = disciplineEdit.coversLine ?? storedDiscipline.coversLine;
  if (editedName === storedDiscipline.name && editedCoversLine === storedDiscipline.coversLine) {
    return { customDiscipline: storedDiscipline };
  }
  const matchingName = findMatchingTasteDisciplineName(editedName, storedFile.customDisciplines, disciplineId);
  if (matchingName !== undefined) {
    return describeDuplicateName(editedName, matchingName);
  }
  const updatedAt = new Date().toISOString();
  const editedDiscipline: ITasteCustomDiscipline = {
    ...storedDiscipline,
    name: editedName,
    coversLine: editedCoversLine,
    updatedAt: updatedAt,
  };
  storeCustomDisciplines(
    storedFile,
    storedFile.customDisciplines.map((customDiscipline) =>
      customDiscipline.id === disciplineId ? editedDiscipline : customDiscipline,
    ),
    updatedAt,
    dataDirOverride,
  );
  return { customDiscipline: editedDiscipline };
}

/**
 * Delete a custom discipline: its preferences and their context entries leave every local section in one write, then
 * the definition goes and `profile.md` is re-rendered. Signals keep their tag; the next upload removes the preferences
 * from the server.
 * @param disciplineId - The custom discipline's identifier.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The deleted definition with how many preferences left, or the refusal when no definition has the id.
 */
export function deleteLocalTasteCustomDiscipline(disciplineId: string, dataDirOverride?: string): ITasteCustomDisciplineChange {
  const storedFile = readTasteCustomDisciplineFile(dataDirOverride);
  const storedDiscipline = storedFile.customDisciplines.find((customDiscipline) => customDiscipline.id === disciplineId);
  if (storedDiscipline === undefined) {
    return describeUnknownDiscipline(disciplineId);
  }
  const deletedAt = new Date().toISOString();
  const joinedProfile = readLocalJoinedTasteProfile(dataDirOverride);
  const countDisciplinePreferences = (tasteSection: ITasteSection<ITasteJoinedPreference>): number =>
    tasteSection.preferences.filter((preference) => preference.discipline === disciplineId).length;
  const affectedProjectSections = Object.entries(joinedProfile.projectSections).filter(
    ([, projectSection]) => countDisciplinePreferences(projectSection) > 0,
  );
  const isUserSectionAffected = joinedProfile.userSection !== null && countDisciplinePreferences(joinedProfile.userSection) > 0;
  const removedPreferenceCount = listNamedTasteSections(joinedProfile).reduce(
    (preferenceTotal, [, tasteSection]) => preferenceTotal + countDisciplinePreferences(tasteSection),
    0,
  );
  if (removedPreferenceCount > 0) {
    writeTasteProfileSections(
      {
        ...(isUserSectionAffected && joinedProfile.userSection !== null
          ? { userSection: removeSectionDisciplinePreferences(joinedProfile.userSection, [disciplineId]) }
          : {}),
        projectSections: Object.fromEntries(
          affectedProjectSections.map(([projectId, projectSection]) => [
            projectId,
            removeSectionDisciplinePreferences(projectSection, [disciplineId]),
          ]),
        ),
      },
      dataDirOverride,
      deletedAt,
    );
  }
  storeCustomDisciplines(
    storedFile,
    storedFile.customDisciplines.filter((customDiscipline) => customDiscipline.id !== disciplineId),
    deletedAt,
    dataDirOverride,
  );
  return { customDiscipline: storedDiscipline, removedPreferenceCount: removedPreferenceCount };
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
  return summarizeLocalTasteEffect(storedTaste.tasteProfile, new Date(), dataDirOverride, storedTaste.tasteContext);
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
  heldBackDisciplines: readonly TasteDisciplineId[] = [],
  serverUploadedAtBySection: Readonly<Record<string, string>> = {},
): void {
  recordTasteSectionUploads(
    buildTasteSectionUploadStates(screenedProfile, uploadedAt, heldBackDisciplines, serverUploadedAtBySection),
    dataDirOverride,
  );
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
}

// Before any write recorded fold points there is none to clear, and creating the file would end the cut-over for the rest.
function clearTasteSectionFoldPoint(sectionName: string, dataDirOverride: string | undefined): void {
  const storedState = readTasteFoldState(dataDirOverride);
  if (storedState === undefined || storedState.foldPoints[sectionName] === undefined) {
    return;
  }
  const { [sectionName]: _clearedFoldPoint, ...remainingFoldPoints } = storedState.foldPoints;
  writeTasteFoldState({ ...storedState, updatedAt: new Date().toISOString(), foldPoints: remainingFoldPoints }, dataDirOverride);
}

/**
 * Clear the whole local profile with its context, `profile.md`, the upload state, the record of a build that did not
 * fit, the effect journals and every fold point, or only one project's section, its entries and its fold point,
 * re-rendering `profile.md` for what remains. A later build then restores what was cleared from the whole journal.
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
    clearTasteFoldState(dataDirOverride);
    fs.rmSync(getTasteProfileViewPath(dataDirOverride), { force: true });
    return remainingProfile;
  }
  clearTasteSectionFoldPoint(projectId, dataDirOverride);
  renderTasteProfileViewFile(readStoredTaste(dataDirOverride), dataDirOverride);
  return remainingProfile;
}