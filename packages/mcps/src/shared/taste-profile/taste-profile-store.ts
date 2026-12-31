/**
 * Local store of the distilled taste profile: its rows (`~/.muggle-ai/taste/profile.json`) and each row's context entry
 * (`~/.muggle-ai/taste/context.json`), written together and stamped with when each record was created and last
 * changed. A profile in the old shape, with evidence and examples inside each preference, is split into the two on
 * first read, and a file without times has them filled on first read.
 */

import * as fs from "fs";
import * as path from "path";

import { TASTE_DEFAULT_DISCIPLINE, TASTE_USER_SECTION_NAME } from "./constants.js";
import { joinTasteSection, splitTasteSection } from "./taste-context-join.js";
import { getTasteContextPath, getTasteProfilePath, getTasteProfileSplitBackupPath } from "./taste-paths.js";
import { isSectionIdentityResolved, resolveSectionPreferenceIdentity } from "./taste-preference-identity.js";
import { isStoredTasteTimesResolved, resolveStoredTasteTimes } from "./taste-record-times.js";
import { resolveTasteSubject } from "./taste-subject.js";
import { stampTasteWrite } from "./taste-write-stamp.js";
import type {
  ITasteFileTimes,
  ITasteJoinedPreference,
  ITastePreferenceRow,
  ITasteProfile,
  ITasteProfileContext,
  ITasteProfileSectionUpdate,
  ITasteSection,
  ITasteStoredProfile,
  ITasteTimeBackfillSources,
  TasteSectionContext,
} from "./types.js";

/**
 * A profile with no sections.
 * @returns `{ userSection: null, projectSections: {} }`.
 */
export function createEmptyTasteProfile(): ITasteProfile {
  return { userSection: null, projectSections: {} };
}

/**
 * A context file with no entries.
 * @returns `{ userSection: null, projectSections: {} }`.
 */
export function createEmptyTasteProfileContext(): ITasteProfileContext {
  return { userSection: null, projectSections: {} };
}

/**
 * Whether a profile holds no section at all.
 * @param tasteProfile - The profile to inspect.
 * @returns True when there is neither a user-wide nor any project section.
 */
export function isTasteProfileEmpty<TPreference>(tasteProfile: ITasteProfile<TPreference>): boolean {
  return tasteProfile.userSection === null && Object.keys(tasteProfile.projectSections).length === 0;
}

// A subject stored under its former name reads under its current one, which says the same thing and stamps nothing.
function resolveSectionClassification<TPreference extends ITastePreferenceRow>(
  storedSection: ITasteSection<TPreference>,
): ITasteSection<TPreference> {
  return {
    ...storedSection,
    preferences: storedSection.preferences.map((storedPreference) => ({
      ...storedPreference,
      discipline: storedPreference.discipline ?? TASTE_DEFAULT_DISCIPLINE,
      ...(storedPreference.subject === undefined ? {} : { subject: resolveTasteSubject(storedPreference.subject) }),
    })),
  };
}

function mapProfileSections<TFrom, TTo>(
  tasteProfile: ITasteProfile<TFrom>,
  mapSection: (tasteSection: ITasteSection<TFrom>) => ITasteSection<TTo>,
): ITasteProfile<TTo> {
  return {
    userSection: tasteProfile.userSection ? mapSection(tasteProfile.userSection) : null,
    projectSections: Object.fromEntries(
      Object.entries(tasteProfile.projectSections).map(([projectId, projectSection]) => [projectId, mapSection(projectSection)]),
    ),
  };
}

function listProfileSections<TPreference>(tasteProfile: ITasteProfile<TPreference>): ITasteSection<TPreference>[] {
  return [...(tasteProfile.userSection ? [tasteProfile.userSection] : []), ...Object.values(tasteProfile.projectSections)];
}

// Evidence inside a stored preference marks the shape before rows and context were split.
function isUnsplitProfile(storedProfile: ITasteProfile<ITasteJoinedPreference>): boolean {
  return listProfileSections(storedProfile).some((storedSection) =>
    storedSection.preferences.some((storedPreference) => Array.isArray(storedPreference.evidence)),
  );
}

function splitJoinedProfile(joinedProfile: ITasteProfile<ITasteJoinedPreference>): ITasteStoredProfile {
  const splitJoinedSection = (joinedSection: ITasteSection<ITasteJoinedPreference>) =>
    splitTasteSection(resolveSectionPreferenceIdentity(joinedSection));
  const splitUserSection = joinedProfile.userSection ? splitJoinedSection(joinedProfile.userSection) : null;
  const splitProjectSections = Object.entries(joinedProfile.projectSections).map(
    ([projectId, projectSection]) => [projectId, splitJoinedSection(projectSection)] as const,
  );
  return {
    tasteProfile: {
      userSection: splitUserSection?.tasteSection ?? null,
      projectSections: Object.fromEntries(
        splitProjectSections.map(([projectId, splitSection]) => [projectId, splitSection.tasteSection]),
      ),
    },
    tasteContext: {
      userSection: splitUserSection?.sectionContext ?? null,
      projectSections: Object.fromEntries(
        splitProjectSections.map(([projectId, splitSection]) => [projectId, splitSection.sectionContext]),
      ),
    },
  };
}

function pickFileTimes(storedFile: Partial<ITasteFileTimes>): ITasteFileTimes {
  return {
    ...(storedFile.createdAt === undefined ? {} : { createdAt: storedFile.createdAt }),
    ...(storedFile.updatedAt === undefined ? {} : { updatedAt: storedFile.updatedAt }),
    ...(storedFile.createdAtSource === undefined ? {} : { createdAtSource: storedFile.createdAtSource }),
  };
}

function readFileModifiedAt(filePath: string): string | undefined {
  try {
    return fs.statSync(filePath).mtime.toISOString();
  } catch {
    return undefined;
  }
}

function readBackfillSources(dataDirOverride: string | undefined): ITasteTimeBackfillSources {
  const profileModifiedAt = readFileModifiedAt(getTasteProfilePath(dataDirOverride));
  const contextModifiedAt = readFileModifiedAt(getTasteContextPath(dataDirOverride)) ?? profileModifiedAt;
  return {
    ...(profileModifiedAt === undefined ? {} : { profileModifiedAt: profileModifiedAt }),
    ...(contextModifiedAt === undefined ? {} : { contextModifiedAt: contextModifiedAt }),
    readAt: new Date().toISOString(),
  };
}

function writeJsonFile(filePath: string, serializable: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(serializable, null, 2)}\n`, "utf-8");
}

/**
 * Every row without an entry and every entry without a row, so a write that breaks the one-entry-per-row pairing is
 * refused before it lands.
 * @param storedProfile - The rows and the context about to be written.
 * @returns One line per broken pair; empty when every row has exactly one entry.
 */
export function findUnpairedTastePreferences(storedProfile: ITasteStoredProfile): string[] {
  const sectionPairs: Array<[string, ITasteSection | null, TasteSectionContext | null]> = [
    [TASTE_USER_SECTION_NAME, storedProfile.tasteProfile.userSection, storedProfile.tasteContext.userSection],
    ...[
      ...new Set([
        ...Object.keys(storedProfile.tasteProfile.projectSections),
        ...Object.keys(storedProfile.tasteContext.projectSections),
      ]),
    ].map(
      (projectId): [string, ITasteSection | null, TasteSectionContext | null] => [
        projectId,
        storedProfile.tasteProfile.projectSections[projectId] ?? null,
        storedProfile.tasteContext.projectSections[projectId] ?? null,
      ],
    ),
  ];
  return sectionPairs.flatMap(([sectionName, tasteSection, sectionContext]) => {
    const rowIds = new Set((tasteSection?.preferences ?? []).map((row) => row.id));
    const entryIds = Object.keys(sectionContext ?? {});
    return [
      ...[...rowIds].filter((rowId) => rowId === undefined || sectionContext?.[rowId] === undefined).map(
        (rowId) => `${sectionName}: row ${rowId ?? "(no id)"} has no context entry`,
      ),
      ...entryIds.filter((entryId) => !rowIds.has(entryId)).map((entryId) => `${sectionName}: entry ${entryId} has no row`),
    ];
  });
}

function writeStoredTaste(storedProfile: ITasteStoredProfile, dataDirOverride?: string): void {
  const unpairedPreferences = findUnpairedTastePreferences(storedProfile);
  if (unpairedPreferences.length > 0) {
    throw new Error(`Refused to write the taste profile: ${unpairedPreferences.join("; ")}`);
  }
  // Context first: an interrupted write leaves the old rows, whose next read pairs or re-splits them.
  writeJsonFile(getTasteContextPath(dataDirOverride), storedProfile.tasteContext);
  writeJsonFile(getTasteProfilePath(dataDirOverride), storedProfile.tasteProfile);
}

function readStoredContext(dataDirOverride?: string): ITasteProfileContext {
  const contextPath = getTasteContextPath(dataDirOverride);
  try {
    if (!fs.existsSync(contextPath)) {
      return createEmptyTasteProfileContext();
    }
    const storedContext = JSON.parse(fs.readFileSync(contextPath, "utf-8")) as Partial<ITasteProfileContext>;
    return {
      ...pickFileTimes(storedContext),
      userSection: storedContext.userSection ?? null,
      projectSections: storedContext.projectSections ?? {},
    };
  } catch {
    return createEmptyTasteProfileContext();
  }
}

// A row the context file lacks reads with an entry built from the row alone; an entry without a row is not read. The
// rebuilt entry keeps the stored entry's own times, which the join does not carry.
function pairSectionContext(tasteSection: ITasteSection, sectionContext: TasteSectionContext | null): TasteSectionContext {
  const pairedContext = splitTasteSection(joinTasteSection(tasteSection, sectionContext ?? {})).sectionContext;
  return Object.fromEntries(
    Object.entries(pairedContext).map(([preferenceId, pairedEntry]) => {
      const storedEntry = sectionContext?.[preferenceId];
      return [
        preferenceId,
        storedEntry === undefined
          ? pairedEntry
          : {
              ...pairedEntry,
              ...(storedEntry.createdAt === undefined ? {} : { createdAt: storedEntry.createdAt }),
              ...(storedEntry.updatedAt === undefined ? {} : { updatedAt: storedEntry.updatedAt }),
              ...(storedEntry.createdAtSource === undefined ? {} : { createdAtSource: storedEntry.createdAtSource }),
            },
      ];
    }),
  );
}

function pairStoredTaste(tasteProfile: ITasteProfile, storedContext: ITasteProfileContext): ITasteStoredProfile {
  return {
    tasteProfile: tasteProfile,
    tasteContext: {
      ...pickFileTimes(storedContext),
      userSection: tasteProfile.userSection ? pairSectionContext(tasteProfile.userSection, storedContext.userSection) : null,
      projectSections: Object.fromEntries(
        Object.entries(tasteProfile.projectSections).map(([projectId, projectSection]) => [
          projectId,
          pairSectionContext(projectSection, storedContext.projectSections[projectId] ?? null),
        ]),
      ),
    },
  };
}

function splitUnsplitProfile(
  unsplitProfile: ITasteProfile<ITasteJoinedPreference>,
  dataDirOverride: string | undefined,
): ITasteStoredProfile {
  const backfillSources = readBackfillSources(dataDirOverride);
  const splitProfile = resolveStoredTasteTimes(splitJoinedProfile(unsplitProfile), backfillSources);
  try {
    fs.copyFileSync(getTasteProfilePath(dataDirOverride), getTasteProfileSplitBackupPath(new Date(), dataDirOverride));
    writeStoredTaste(splitProfile, dataDirOverride);
  } catch {
    // The split derives from the file alone, so an unwritable one yields the same rows and entries on the next read.
  }
  return splitProfile;
}

/**
 * Read the local profile's rows and their context entries. A preference stored without a discipline reads as WebUi, and
 * one whose subject has a former name reads under the current name;
 * one without an id gets one, and a record without its creation or last-change time has it filled from the best real
 * source, both written back so every later read gives the same ids and times. A profile in the old shape is split into
 * rows and entries with no change to ids, counts or dates, after a backup of the file.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The rows and their entries; empty when the profile is missing or unreadable.
 */
export function readStoredTaste(dataDirOverride?: string): ITasteStoredProfile {
  const profilePath = getTasteProfilePath(dataDirOverride);
  try {
    if (!fs.existsSync(profilePath)) {
      return { tasteProfile: createEmptyTasteProfile(), tasteContext: createEmptyTasteProfileContext() };
    }
    const parsedProfile = JSON.parse(fs.readFileSync(profilePath, "utf-8")) as Partial<ITasteProfile<ITasteJoinedPreference>>;
    const storedProfile = {
      ...pickFileTimes(parsedProfile),
      ...mapProfileSections(
        { userSection: parsedProfile.userSection ?? null, projectSections: parsedProfile.projectSections ?? {} },
        resolveSectionClassification,
      ),
    };
    if (isUnsplitProfile(storedProfile)) {
      return splitUnsplitProfile(storedProfile, dataDirOverride);
    }
    const storedContext = readStoredContext(dataDirOverride);
    const isIdentityResolved = listProfileSections(storedProfile).every(isSectionIdentityResolved);
    const pairedTaste = pairStoredTaste(
      isIdentityResolved
        ? storedProfile
        : { ...storedProfile, ...mapProfileSections(storedProfile, resolveSectionPreferenceIdentity) },
      storedContext,
    );
    if (isIdentityResolved && isStoredTasteTimesResolved(pairedTaste)) {
      return pairedTaste;
    }
    const resolvedTaste = resolveStoredTasteTimes(pairedTaste, readBackfillSources(dataDirOverride));
    try {
      writeStoredTaste(resolvedTaste, dataDirOverride);
    } catch {
      // Ids derive from content and times from the file, so an unwritable file still yields the same on the next read.
    }
    return resolvedTaste;
  } catch {
    return { tasteProfile: createEmptyTasteProfile(), tasteContext: createEmptyTasteProfileContext() };
  }
}

/**
 * Read the local profile's rows only.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The rows; see {@link readStoredTaste}.
 */
export function readTasteProfile(dataDirOverride?: string): ITasteProfile {
  return readStoredTaste(dataDirOverride).tasteProfile;
}

/**
 * Replace each section the update names, rows and entries together, and keep the others, as the backend's PUT does.
 * Every preference written carries an id; ids already present are kept. Times are stamped against the stored records
 * (see {@link stampTasteWrite}), all from one clock reading.
 * @param sectionUpdate - Sections to replace, each preference with its context fields beside it.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @param writtenAt - ISO-8601 time of the write; defaults to now.
 * @returns The rows and entries as written.
 * @throws Error when the write would leave a row without an entry or an entry without a row.
 */
export function writeTasteProfileSections(
  sectionUpdate: ITasteProfileSectionUpdate<ITasteJoinedPreference>,
  dataDirOverride?: string,
  writtenAt: string = new Date().toISOString(),
): ITasteStoredProfile {
  const storedTaste = readStoredTaste(dataDirOverride);
  const writtenSections = splitJoinedProfile({
    userSection: sectionUpdate.userSection ?? null,
    projectSections: sectionUpdate.projectSections ?? {},
  });
  const updatedTaste = stampTasteWrite(
    {
      tasteProfile: {
        ...pickFileTimes(storedTaste.tasteProfile),
        userSection: sectionUpdate.userSection ? writtenSections.tasteProfile.userSection : storedTaste.tasteProfile.userSection,
        projectSections: { ...storedTaste.tasteProfile.projectSections, ...writtenSections.tasteProfile.projectSections },
      },
      tasteContext: {
        ...pickFileTimes(storedTaste.tasteContext),
        userSection: sectionUpdate.userSection ? writtenSections.tasteContext.userSection : storedTaste.tasteContext.userSection,
        projectSections: { ...storedTaste.tasteContext.projectSections, ...writtenSections.tasteContext.projectSections },
      },
    },
    storedTaste,
    writtenAt,
  );
  writeStoredTaste(updatedTaste, dataDirOverride);
  return updatedTaste;
}

/**
 * Remove the whole local profile with its context, or only one project's section and its entries.
 * @param projectId - When given, only this project's section is removed.
 * @param dataDirOverride - Muggle home directory to use instead of `~/.muggle-ai` (tests).
 * @returns The rows left on disk (empty after a full clear).
 */
export function clearTasteProfile(projectId?: string, dataDirOverride?: string): ITasteProfile {
  if (projectId === undefined) {
    fs.rmSync(getTasteProfilePath(dataDirOverride), { force: true });
    fs.rmSync(getTasteContextPath(dataDirOverride), { force: true });
    return createEmptyTasteProfile();
  }

  const storedTaste = readStoredTaste(dataDirOverride);
  const remainingProjectSections = { ...storedTaste.tasteProfile.projectSections };
  const remainingProjectContexts = { ...storedTaste.tasteContext.projectSections };
  delete remainingProjectSections[projectId];
  delete remainingProjectContexts[projectId];
  const remainingTaste = stampTasteWrite(
    {
      tasteProfile: { ...storedTaste.tasteProfile, projectSections: remainingProjectSections },
      tasteContext: { ...storedTaste.tasteContext, projectSections: remainingProjectContexts },
    },
    storedTaste,
    new Date().toISOString(),
  );
  writeStoredTaste(remainingTaste, dataDirOverride);
  return remainingTaste.tasteProfile;
}
