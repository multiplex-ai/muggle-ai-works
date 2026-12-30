/**
 * Stamps the times of a profile write: each written record is compared with the stored one, and what differs takes
 * the write's single clock reading. A write that changes nothing leaves every time as stored, and the writer never
 * supplies a change time. A row's first-seen time is support the fold derives, not a time the write stamps.
 */

import { toCanonicalJson } from "./taste-canonical-json.js";
import { isIsoTime } from "./taste-iso-time.js";
import type {
  ITasteContextEntry,
  ITasteCreationTime,
  ITasteFileTimes,
  ITastePreferenceExamples,
  ITastePreferenceRow,
  ITasteSection,
  ITasteStoredProfile,
  TasteSectionContext,
} from "./types.js";

function isSameContent(leftContent: unknown, rightContent: unknown): boolean {
  return toCanonicalJson(leftContent) === toCanonicalJson(rightContent);
}

function selectRowChangeFields(row: ITastePreferenceRow): unknown {
  return {
    statement: row.statement,
    appliesWhen: row.appliesWhen,
    category: row.category,
    discipline: row.discipline,
    subject: row.subject,
    isChatBacked: row.isChatBacked === true,
  };
}

function selectExamplesText(examples: ITastePreferenceExamples | undefined): unknown {
  return examples === undefined ? undefined : { follows: examples.follows, breaks: examples.breaks };
}

function selectEntryChangeFields(contextEntry: ITasteContextEntry): unknown {
  return {
    context: contextEntry.context,
    examples: selectExamplesText(contextEntry.examples),
    evidence: contextEntry.evidence,
    signalRefs: contextEntry.signalRefs,
    absorbed: (contextEntry.absorbed ?? []).map((absorbedPreference) => ({
      id: absorbedPreference.id,
      statement: absorbedPreference.statement,
    })),
  };
}

function hasNewlyAbsorbed(contextEntry: ITasteContextEntry | undefined, storedEntry: ITasteContextEntry | undefined): boolean {
  const storedAbsorbedIds = new Set((storedEntry?.absorbed ?? []).map((absorbedPreference) => absorbedPreference.id));
  return (contextEntry?.absorbed ?? []).some((absorbedPreference) => !storedAbsorbedIds.has(absorbedPreference.id));
}

// A new row may carry an earlier creation time from a seed, never one later than the write.
function resolveNewRowCreationTime(writtenCreatedAt: string | undefined, writtenAt: string): ITasteCreationTime {
  const isEarlierSeedTime = isIsoTime(writtenCreatedAt) && Date.parse(writtenCreatedAt) <= Date.parse(writtenAt);
  return { createdAt: isEarlierSeedTime ? writtenCreatedAt : writtenAt };
}

function toRowCreationTime(storedRow: ITastePreferenceRow, writtenAt: string): ITasteCreationTime {
  return {
    createdAt: storedRow.createdAt ?? writtenAt,
    ...(storedRow.createdAtSource === undefined ? {} : { createdAtSource: storedRow.createdAtSource }),
  };
}

// A merge may move the creation time to an absorbed row's, whose estimate source then comes with it.
function resolveRowCreationTime(
  baseCreationTime: ITasteCreationTime,
  contextEntry: ITasteContextEntry | undefined,
  storedRowsById: ReadonlyMap<string, ITastePreferenceRow>,
  writtenAt: string,
): ITasteCreationTime {
  const absorbedCreationTimes = (contextEntry?.absorbed ?? []).flatMap((absorbedPreference) => {
    const absorbedRow = storedRowsById.get(absorbedPreference.id);
    return absorbedRow === undefined ? [] : [toRowCreationTime(absorbedRow, writtenAt)];
  });
  return [baseCreationTime, ...absorbedCreationTimes].reduce((earliestTime, candidateTime) =>
    Date.parse(candidateTime.createdAt) < Date.parse(earliestTime.createdAt) ? candidateTime : earliestTime,
  );
}

function stripRowTimes(row: ITastePreferenceRow): ITastePreferenceRow {
  const { createdAt: _writtenCreatedAt, updatedAt: _writtenUpdatedAt, createdAtSource: _writtenSource, ...rowFields } = row;
  return rowFields;
}

function stampRow(
  row: ITastePreferenceRow,
  contextEntry: ITasteContextEntry | undefined,
  storedRowsById: ReadonlyMap<string, ITastePreferenceRow>,
  storedEntry: ITasteContextEntry | undefined,
  writtenAt: string,
): { stampedRow: ITastePreferenceRow; isChanged: boolean } {
  const storedRow = row.id === undefined ? undefined : storedRowsById.get(row.id);
  const isChanged =
    storedRow === undefined ||
    !isSameContent(selectRowChangeFields(row), selectRowChangeFields(storedRow)) ||
    hasNewlyAbsorbed(contextEntry, storedEntry);
  const creationTime = resolveRowCreationTime(
    storedRow === undefined ? resolveNewRowCreationTime(row.createdAt, writtenAt) : toRowCreationTime(storedRow, writtenAt),
    contextEntry,
    storedRowsById,
    writtenAt,
  );
  return {
    stampedRow: {
      ...stripRowTimes(row),
      createdAt: creationTime.createdAt,
      updatedAt: isChanged ? writtenAt : (storedRow?.updatedAt ?? writtenAt),
      ...(creationTime.createdAtSource === undefined ? {} : { createdAtSource: creationTime.createdAtSource }),
    },
    isChanged: isChanged,
  };
}

function stampEntry(
  contextEntry: ITasteContextEntry,
  stampedRow: ITastePreferenceRow,
  storedEntry: ITasteContextEntry | undefined,
  storedAbsorbedAtById: ReadonlyMap<string, string>,
  writtenAt: string,
): { stampedEntry: ITasteContextEntry; isChanged: boolean } {
  const isChanged = storedEntry === undefined || !isSameContent(selectEntryChangeFields(contextEntry), selectEntryChangeFields(storedEntry));
  const { createdAtSource: _writtenSource, ...entryFields } = contextEntry;
  const isExamplesUnchanged =
    storedEntry?.examples !== undefined && isSameContent(selectExamplesText(contextEntry.examples), selectExamplesText(storedEntry.examples));
  return {
    stampedEntry: {
      ...entryFields,
      ...(contextEntry.examples === undefined
        ? {}
        : {
            examples: {
              follows: contextEntry.examples.follows,
              breaks: contextEntry.examples.breaks,
              writtenAt: isExamplesUnchanged ? (storedEntry?.examples?.writtenAt ?? writtenAt) : writtenAt,
            },
          }),
      ...(contextEntry.absorbed === undefined
        ? {}
        : {
            absorbed: contextEntry.absorbed.map((absorbedPreference) => ({
              id: absorbedPreference.id,
              statement: absorbedPreference.statement,
              absorbedAt: storedAbsorbedAtById.get(absorbedPreference.id) ?? writtenAt,
            })),
          }),
      createdAt: stampedRow.createdAt as string,
      ...(stampedRow.createdAtSource === undefined ? {} : { createdAtSource: stampedRow.createdAtSource }),
      updatedAt: isChanged ? writtenAt : (storedEntry?.updatedAt ?? writtenAt),
    },
    isChanged: isChanged,
  };
}

/**
 * Stamp one written section against the stored one. A new row takes the write's time as `updatedAt` and as `createdAt`
 * unless it carries an earlier one from a seed; a stored row keeps its `createdAt`, or takes an absorbed row's earlier
 * one, and moves `updatedAt` only when its rule, scope, category, discipline, subject or chat backing changed or it
 * absorbed a row; an entry takes its row's `createdAt` and moves `updatedAt` when its context, examples, evidence,
 * signal references or absorbed list changed; examples keep `writtenAt` while their text stands; an absorbed preference
 * keeps its stored `absorbedAt` and otherwise takes the write's time; the section moves `updatedAt` when a row or entry
 * was added, changed or removed. Times the writer sent are ignored.
 * @param writtenSection - The section about to be stored.
 * @param writtenContext - Its entries by row id.
 * @param storedSection - The section as stored; null when the write creates it.
 * @param storedContext - The stored entries by row id; null when none.
 * @param writtenAt - The write's single clock reading.
 * @returns The section and its entries, stamped.
 */
export function stampTasteSectionWrite(
  writtenSection: ITasteSection,
  writtenContext: TasteSectionContext,
  storedSection: ITasteSection | null,
  storedContext: TasteSectionContext | null,
  writtenAt: string,
): { tasteSection: ITasteSection; sectionContext: TasteSectionContext } {
  const storedRowsById = new Map(
    (storedSection?.preferences ?? []).flatMap((storedRow) => (storedRow.id === undefined ? [] : [[storedRow.id, storedRow] as const])),
  );
  const storedAbsorbedAtById = new Map(
    Object.values(storedContext ?? {}).flatMap((storedEntry) =>
      (storedEntry.absorbed ?? []).flatMap((absorbedPreference) =>
        isIsoTime(absorbedPreference.absorbedAt) ? [[absorbedPreference.id, absorbedPreference.absorbedAt] as const] : [],
      ),
    ),
  );
  let isSectionChanged = storedSection === null;
  const stampedContext: TasteSectionContext = {};
  const stampedRows = writtenSection.preferences.map((row) => {
    const contextEntry = row.id === undefined ? undefined : writtenContext[row.id];
    const storedEntry = row.id === undefined ? undefined : storedContext?.[row.id];
    const rowStamp = stampRow(row, contextEntry, storedRowsById, storedEntry, writtenAt);
    isSectionChanged = isSectionChanged || rowStamp.isChanged;
    if (contextEntry !== undefined) {
      const entryStamp = stampEntry(contextEntry, rowStamp.stampedRow, storedEntry, storedAbsorbedAtById, writtenAt);
      isSectionChanged = isSectionChanged || entryStamp.isChanged;
      stampedContext[contextEntry.preferenceId] = entryStamp.stampedEntry;
    }
    return rowStamp.stampedRow;
  });
  const writtenIds = new Set(stampedRows.map((row) => row.id));
  isSectionChanged = isSectionChanged || [...storedRowsById.keys()].some((storedId) => !writtenIds.has(storedId));
  const { createdAt: _writtenCreatedAt, updatedAt: _writtenUpdatedAt, createdAtSource: _writtenSource, uploadedAt: _remoteUploadedAt, ...sectionFields } =
    writtenSection;
  return {
    tasteSection: {
      ...sectionFields,
      preferences: stampedRows,
      createdAt: storedSection?.createdAt ?? writtenAt,
      ...(storedSection?.createdAtSource === undefined ? {} : { createdAtSource: storedSection.createdAtSource }),
      updatedAt: isSectionChanged ? writtenAt : (storedSection?.updatedAt ?? writtenAt),
    },
    sectionContext: stampedContext,
  };
}

function stampFileTimes<TFile extends ITasteFileTimes>(writtenFile: TFile, storedFile: TFile, writtenAt: string): TFile {
  const { createdAt: _writtenCreatedAt, updatedAt: _writtenUpdatedAt, createdAtSource: _writtenSource, ...writtenContent } = writtenFile;
  const { createdAt: _storedCreatedAt, updatedAt: _storedUpdatedAt, createdAtSource: _storedSource, ...storedContent } = storedFile;
  const isChanged = !isSameContent(writtenContent, storedContent);
  return {
    ...writtenContent,
    createdAt: storedFile.createdAt ?? writtenAt,
    ...(storedFile.createdAtSource === undefined ? {} : { createdAtSource: storedFile.createdAtSource }),
    updatedAt: isChanged ? writtenAt : (storedFile.updatedAt ?? writtenAt),
  } as TFile;
}

/**
 * Stamp a whole write against what is stored: each section per {@link stampTasteSectionWrite}, then each file root,
 * whose `updatedAt` moves when anything in the file changed.
 * @param writtenTaste - The rows and entries about to be stored.
 * @param storedTaste - The rows and entries as stored.
 * @param writtenAt - The write's single clock reading.
 * @returns The rows and entries, stamped.
 */
export function stampTasteWrite(
  writtenTaste: ITasteStoredProfile,
  storedTaste: ITasteStoredProfile,
  writtenAt: string,
): ITasteStoredProfile {
  const stampNamedSection = (
    writtenSection: ITasteSection,
    writtenContext: TasteSectionContext | null,
    storedSection: ITasteSection | null,
    storedContext: TasteSectionContext | null,
  ) => stampTasteSectionWrite(writtenSection, writtenContext ?? {}, storedSection, storedContext, writtenAt);
  const userSectionStamp =
    writtenTaste.tasteProfile.userSection === null
      ? null
      : stampNamedSection(
          writtenTaste.tasteProfile.userSection,
          writtenTaste.tasteContext.userSection,
          storedTaste.tasteProfile.userSection,
          storedTaste.tasteContext.userSection,
        );
  const projectSectionStamps = Object.entries(writtenTaste.tasteProfile.projectSections).map(
    ([projectId, projectSection]) =>
      [
        projectId,
        stampNamedSection(
          projectSection,
          writtenTaste.tasteContext.projectSections[projectId] ?? null,
          storedTaste.tasteProfile.projectSections[projectId] ?? null,
          storedTaste.tasteContext.projectSections[projectId] ?? null,
        ),
      ] as const,
  );
  return {
    tasteProfile: stampFileTimes(
      {
        ...writtenTaste.tasteProfile,
        userSection: userSectionStamp?.tasteSection ?? null,
        projectSections: Object.fromEntries(projectSectionStamps.map(([projectId, sectionStamp]) => [projectId, sectionStamp.tasteSection])),
      },
      storedTaste.tasteProfile,
      writtenAt,
    ),
    tasteContext: stampFileTimes(
      {
        ...writtenTaste.tasteContext,
        userSection: userSectionStamp?.sectionContext ?? null,
        projectSections: Object.fromEntries(projectSectionStamps.map(([projectId, sectionStamp]) => [projectId, sectionStamp.sectionContext])),
      },
      storedTaste.tasteContext,
      writtenAt,
    ),
  };
}
