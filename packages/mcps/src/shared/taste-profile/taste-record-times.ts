/**
 * Fills the creation and last-change times a taste file stored before records carried them, from the best real
 * source: a recorded value, the oldest supporting signal, the row's last-seen time, the section's distilled time, the
 * file's modification time, and only then the time of the read. Each estimated creation time names its source. A row
 * stored before rows carried a creation time kept it as its first-seen time, which becomes its creation time.
 */

import { earliestIsoTime, isIsoTime, laterIsoTime } from "./taste-iso-time.js";
import {
  TasteTimeSource,
  type ITasteContextEntry,
  type ITasteCreationTime,
  type ITasteFileTimes,
  type ITastePreferenceRow,
  type ITasteSection,
  type ITasteStoredProfile,
  type ITasteTimeBackfillSources,
  type TasteSectionContext,
} from "./types.js";

function withCreationTime<TRecord extends object>(storedRecord: TRecord, creationTime: ITasteCreationTime): TRecord {
  const { createdAtSource: _storedSource, ...recordFields } = storedRecord as TRecord & { createdAtSource?: TasteTimeSource };
  return {
    ...recordFields,
    createdAt: creationTime.createdAt,
    ...(creationTime.createdAtSource === undefined ? {} : { createdAtSource: creationTime.createdAtSource }),
  } as TRecord;
}

function firstPresentTime(
  candidateTimes: readonly [string | undefined, TasteTimeSource][],
  readAt: string,
): ITasteCreationTime {
  const presentCandidate = candidateTimes.find(([candidateTime]) => isIsoTime(candidateTime));
  return presentCandidate === undefined
    ? { createdAt: readAt, createdAtSource: TasteTimeSource.ReadTime }
    : { createdAt: presentCandidate[0] as string, createdAtSource: presentCandidate[1] };
}

/**
 * A row's creation time: its recorded `createdAt`, else the `firstSeenAt` a row stored before rows carried a creation
 * time kept it as, else the oldest signal its entry names, its last-seen time, the section's distilled time, the file's
 * modification time, or the time of the read.
 * @param row - The stored row.
 * @param contextEntry - Its context entry, when there is one.
 * @param distilledAt - The section's distilled time.
 * @param fileModifiedAt - The profile file's modification time, when readable.
 * @param readAt - The time of the read.
 * @returns The creation time and, when estimated, its source.
 */
export function resolveTasteRowCreationTime(
  row: ITastePreferenceRow,
  contextEntry: ITasteContextEntry | undefined,
  distilledAt: string,
  fileModifiedAt: string | undefined,
  readAt: string,
): ITasteCreationTime {
  const recordedCreatedAt = isIsoTime(row.createdAt) ? row.createdAt : row.firstSeenAt;
  if (isIsoTime(recordedCreatedAt)) {
    return { createdAt: recordedCreatedAt, ...(row.createdAtSource === undefined ? {} : { createdAtSource: row.createdAtSource }) };
  }
  const oldestSignalAt = earliestIsoTime([
    ...(contextEntry?.signalRefs ?? []).map((signalRef) => signalRef.recordedAt),
    ...(contextEntry?.evidence ?? []).map((evidence) => evidence.recordedAt),
  ]);
  return firstPresentTime(
    [
      [oldestSignalAt, TasteTimeSource.Signal],
      [row.lastSeenAt, TasteTimeSource.LastSeen],
      [distilledAt, TasteTimeSource.Distilled],
      [fileModifiedAt, TasteTimeSource.FileModified],
    ],
    readAt,
  );
}

// A record's last change is the last build that wrote it, and never before it existed.
function resolveFallbackUpdatedAt(distilledAt: string, createdAt: string): string {
  return isIsoTime(distilledAt) ? laterIsoTime(distilledAt, createdAt) : createdAt;
}

function resolveEntryTimes(contextEntry: ITasteContextEntry, row: ITastePreferenceRow, distilledAt: string): ITasteContextEntry {
  const rowCreationTime: ITasteCreationTime = {
    createdAt: row.createdAt as string,
    ...(row.createdAtSource === undefined ? {} : { createdAtSource: row.createdAtSource }),
  };
  const timedEntry = isIsoTime(contextEntry.createdAt) ? contextEntry : withCreationTime(contextEntry, rowCreationTime);
  const updatedAt = isIsoTime(contextEntry.updatedAt) ? contextEntry.updatedAt : (row.updatedAt as string);
  const absorbedAt = isIsoTime(distilledAt) ? distilledAt : updatedAt;
  return {
    ...timedEntry,
    updatedAt: updatedAt,
    ...(contextEntry.examples === undefined
      ? {}
      : {
          examples: {
            ...contextEntry.examples,
            writtenAt: isIsoTime(contextEntry.examples.writtenAt) ? contextEntry.examples.writtenAt : updatedAt,
          },
        }),
    ...(contextEntry.absorbed === undefined
      ? {}
      : {
          absorbed: contextEntry.absorbed.map((absorbedPreference) => ({
            ...absorbedPreference,
            absorbedAt: isIsoTime(absorbedPreference.absorbedAt) ? absorbedPreference.absorbedAt : absorbedAt,
          })),
        }),
  };
}

function resolveSectionCreationTime(
  tasteSection: ITasteSection<ITastePreferenceRow>,
  fileModifiedAt: string | undefined,
  readAt: string,
): ITasteCreationTime {
  if (isIsoTime(tasteSection.createdAt)) {
    return {
      createdAt: tasteSection.createdAt,
      ...(tasteSection.createdAtSource === undefined ? {} : { createdAtSource: tasteSection.createdAtSource }),
    };
  }
  const earliestRow = [...tasteSection.preferences]
    .filter((row) => isIsoTime(row.createdAt))
    .sort((leftRow, rightRow) => Date.parse(leftRow.createdAt as string) - Date.parse(rightRow.createdAt as string))[0];
  if (earliestRow !== undefined) {
    return {
      createdAt: earliestRow.createdAt as string,
      ...(earliestRow.createdAtSource === undefined ? {} : { createdAtSource: earliestRow.createdAtSource }),
    };
  }
  return firstPresentTime(
    [
      [tasteSection.distilledAt, TasteTimeSource.Distilled],
      [fileModifiedAt, TasteTimeSource.FileModified],
    ],
    readAt,
  );
}

/**
 * Fill every missing time of one section and its entries. A row takes its creation time per
 * {@link resolveTasteRowCreationTime}, the same time as its first-seen time when it was stored before rows carried
 * either, and the section's distilled time as its last change; an entry takes its row's times; examples take their entry's last change; an
 * absorbed preference takes the section's distilled time; the section takes its earliest row's creation time, else its
 * distilled time. Recorded times are kept.
 * @param tasteSection - The stored section.
 * @param sectionContext - Its entries by row id.
 * @param backfillSources - File times and the read time.
 * @returns The section and its entries with every time present.
 */
export function resolveTasteSectionTimes<TRow extends ITastePreferenceRow>(
  tasteSection: ITasteSection<TRow>,
  sectionContext: TasteSectionContext,
  backfillSources: ITasteTimeBackfillSources,
): { tasteSection: ITasteSection<TRow>; sectionContext: TasteSectionContext } {
  const timedRows = tasteSection.preferences.map((row) => {
    const contextEntry = row.id === undefined ? undefined : sectionContext[row.id];
    const creationTime = resolveTasteRowCreationTime(
      row,
      contextEntry,
      tasteSection.distilledAt,
      backfillSources.profileModifiedAt,
      backfillSources.readAt,
    );
    const isStoredBeforeRowTimes = !isIsoTime(row.createdAt) && !isIsoTime(row.firstSeenAt);
    return {
      ...withCreationTime(row, creationTime),
      ...(isStoredBeforeRowTimes ? { firstSeenAt: creationTime.createdAt } : {}),
      updatedAt: isIsoTime(row.updatedAt) ? row.updatedAt : resolveFallbackUpdatedAt(tasteSection.distilledAt, creationTime.createdAt),
    };
  });
  const timedContext: TasteSectionContext = Object.fromEntries(
    timedRows.flatMap((row) => {
      const contextEntry = row.id === undefined ? undefined : sectionContext[row.id];
      return contextEntry === undefined ? [] : [[row.id as string, resolveEntryTimes(contextEntry, row, tasteSection.distilledAt)]];
    }),
  );
  const timedSection = { ...tasteSection, preferences: timedRows };
  const sectionCreationTime = resolveSectionCreationTime(timedSection, backfillSources.profileModifiedAt, backfillSources.readAt);
  return {
    tasteSection: {
      ...withCreationTime(timedSection, sectionCreationTime),
      updatedAt: isIsoTime(tasteSection.updatedAt)
        ? tasteSection.updatedAt
        : resolveFallbackUpdatedAt(tasteSection.distilledAt, sectionCreationTime.createdAt),
    },
    sectionContext: timedContext,
  };
}

/**
 * Fill a file root's missing times from the file's modification time, else the time of the read.
 * @param fileTimes - The root as stored.
 * @param fileModifiedAt - The file's modification time, when readable.
 * @param readAt - The time of the read.
 * @returns The root's times, every one present.
 */
export function resolveTasteFileTimes(
  fileTimes: ITasteFileTimes,
  fileModifiedAt: string | undefined,
  readAt: string,
): ITasteFileTimes {
  const creationTime: ITasteCreationTime = isIsoTime(fileTimes.createdAt)
    ? { createdAt: fileTimes.createdAt, ...(fileTimes.createdAtSource === undefined ? {} : { createdAtSource: fileTimes.createdAtSource }) }
    : firstPresentTime([[fileModifiedAt, TasteTimeSource.FileModified]], readAt);
  return {
    createdAt: creationTime.createdAt,
    ...(creationTime.createdAtSource === undefined ? {} : { createdAtSource: creationTime.createdAtSource }),
    updatedAt: isIsoTime(fileTimes.updatedAt)
      ? fileTimes.updatedAt
      : laterIsoTime(isIsoTime(fileModifiedAt) ? fileModifiedAt : readAt, creationTime.createdAt),
  };
}

function hasSectionTimes(tasteSection: ITasteSection<ITastePreferenceRow>, sectionContext: TasteSectionContext): boolean {
  return (
    isIsoTime(tasteSection.createdAt) &&
    isIsoTime(tasteSection.updatedAt) &&
    tasteSection.preferences.every((row) => isIsoTime(row.createdAt) && isIsoTime(row.updatedAt)) &&
    Object.values(sectionContext).every(
      (contextEntry) =>
        isIsoTime(contextEntry.createdAt) &&
        isIsoTime(contextEntry.updatedAt) &&
        (contextEntry.examples === undefined || isIsoTime(contextEntry.examples.writtenAt)) &&
        (contextEntry.absorbed ?? []).every((absorbedPreference) => isIsoTime(absorbedPreference.absorbedAt)),
    )
  );
}

/**
 * Whether every record of a stored profile and its context already carries its times.
 * @param storedTaste - The rows and entries as read.
 * @returns True when nothing needs filling.
 */
export function isStoredTasteTimesResolved(storedTaste: ITasteStoredProfile): boolean {
  const { tasteProfile: tasteProfile, tasteContext: tasteContext } = storedTaste;
  const isRootTimed = (fileTimes: ITasteFileTimes): boolean => isIsoTime(fileTimes.createdAt) && isIsoTime(fileTimes.updatedAt);
  return (
    isRootTimed(tasteProfile) &&
    isRootTimed(tasteContext) &&
    (tasteProfile.userSection === null || hasSectionTimes(tasteProfile.userSection, tasteContext.userSection ?? {})) &&
    Object.entries(tasteProfile.projectSections).every(([projectId, projectSection]) =>
      hasSectionTimes(projectSection, tasteContext.projectSections[projectId] ?? {}),
    )
  );
}

/**
 * Fill every missing time of a stored profile and its context; see {@link resolveTasteSectionTimes} and
 * {@link resolveTasteFileTimes}. Recorded times are kept. The input is not modified.
 * @param storedTaste - The rows and entries as read, every row identified and paired with its entry.
 * @param backfillSources - File times and the read time.
 * @returns The rows and entries with every time present.
 */
export function resolveStoredTasteTimes(
  storedTaste: ITasteStoredProfile,
  backfillSources: ITasteTimeBackfillSources,
): ITasteStoredProfile {
  const { tasteProfile: tasteProfile, tasteContext: tasteContext } = storedTaste;
  const timedUserSection =
    tasteProfile.userSection === null
      ? null
      : resolveTasteSectionTimes(tasteProfile.userSection, tasteContext.userSection ?? {}, backfillSources);
  const timedProjectSections = Object.entries(tasteProfile.projectSections).map(
    ([projectId, projectSection]) =>
      [projectId, resolveTasteSectionTimes(projectSection, tasteContext.projectSections[projectId] ?? {}, backfillSources)] as const,
  );
  return {
    tasteProfile: {
      ...tasteProfile,
      ...resolveTasteFileTimes(tasteProfile, backfillSources.profileModifiedAt, backfillSources.readAt),
      userSection: timedUserSection?.tasteSection ?? null,
      projectSections: Object.fromEntries(timedProjectSections.map(([projectId, timedSection]) => [projectId, timedSection.tasteSection])),
    },
    tasteContext: {
      ...tasteContext,
      ...resolveTasteFileTimes(tasteContext, backfillSources.contextModifiedAt, backfillSources.readAt),
      userSection: timedUserSection?.sectionContext ?? null,
      projectSections: Object.fromEntries(timedProjectSections.map(([projectId, timedSection]) => [projectId, timedSection.sectionContext])),
    },
  };
}
