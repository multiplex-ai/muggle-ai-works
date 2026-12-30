/** Tests for filling the times of a taste file stored before records carried them. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getTasteContextPath, getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import { readStoredTaste } from "../shared/taste-profile/taste-profile-store.js";
import {
  isStoredTasteTimesResolved,
  resolveTasteFileTimes,
  resolveTasteRowCreationTime,
  resolveTasteSectionTimes,
} from "../shared/taste-profile/taste-record-times.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  TasteSubject,
  TasteTimeSource,
  type ITasteContextEntry,
  type ITastePreferenceRow,
} from "../shared/taste-profile/types.js";

const READ_AT = "2026-12-16T12:00:00.000Z";
const DISTILLED_AT = "2026-12-10T00:00:00.000Z";
const FILE_MODIFIED_AT = "2026-12-11T00:00:00.000Z";

function buildRow(overrides: Partial<ITastePreferenceRow> = {}): ITastePreferenceRow {
  return {
    id: "tp_00000000b001",
    subject: TasteSubject.Product,
    statement: "save: bottom-right",
    appliesWhen: "settings forms",
    category: TasteCategory.Interaction,
    discipline: TasteDiscipline.WebUi,
    signalCount: 3,
    lastSeenAt: "2026-12-05T00:00:00.000Z",
    ...overrides,
  };
}

function buildEntry(overrides: Partial<ITasteContextEntry> = {}): ITasteContextEntry {
  return {
    preferenceId: "tp_00000000b001",
    context: "Reviewer moved the save button",
    evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "move it right", recordedAt: "2026-12-03T00:00:00.000Z" }],
    signalRefs: [{ kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-28T00:00:00.000Z", signalId: "ts_000000000001" }],
    ...overrides,
  };
}

describe("resolveTasteRowCreationTime", () => {
  it("keeps a recorded firstSeenAt and marks nothing", () => {
    expect(
      resolveTasteRowCreationTime(buildRow({ firstSeenAt: "2026-11-01T00:00:00.000Z" }), buildEntry(), DISTILLED_AT, FILE_MODIFIED_AT, READ_AT),
    ).toEqual({ createdAt: "2026-11-01T00:00:00.000Z" });
  });

  it("takes the oldest signal among the entry's references and evidence", () => {
    expect(resolveTasteRowCreationTime(buildRow(), buildEntry(), DISTILLED_AT, FILE_MODIFIED_AT, READ_AT)).toEqual({
      createdAt: "2026-11-28T00:00:00.000Z",
      createdAtSource: TasteTimeSource.Signal,
    });
  });

  it.each([
    ["last seen", buildRow(), DISTILLED_AT, FILE_MODIFIED_AT, { createdAt: "2026-12-05T00:00:00.000Z", createdAtSource: TasteTimeSource.LastSeen }],
    ["distilled", buildRow({ lastSeenAt: "" }), DISTILLED_AT, FILE_MODIFIED_AT, { createdAt: DISTILLED_AT, createdAtSource: TasteTimeSource.Distilled }],
    ["file time", buildRow({ lastSeenAt: "" }), "", FILE_MODIFIED_AT, { createdAt: FILE_MODIFIED_AT, createdAtSource: TasteTimeSource.FileModified }],
    ["read time", buildRow({ lastSeenAt: "" }), "", undefined, { createdAt: READ_AT, createdAtSource: TasteTimeSource.ReadTime }],
  ])("falls back to the %s when nothing earlier is present", (_sourceName, row, distilledAt, fileModifiedAt, expectedTime) => {
    expect(resolveTasteRowCreationTime(row, undefined, distilledAt, fileModifiedAt, READ_AT)).toEqual(expectedTime);
  });
});

describe("resolveTasteSectionTimes", () => {
  it("fills a row, its entry, its examples, its absorbed rules and the section from the design's sources", () => {
    const timedSection = resolveTasteSectionTimes(
      { preferences: [buildRow()], distilledAt: DISTILLED_AT },
      {
        tp_00000000b001: buildEntry({
          examples: { follows: "[Cancel] [Save]", breaks: "[Save] [Cancel]" },
          absorbed: [{ id: "tp_00000000b002", statement: "primary: right" }],
        }),
      },
      { profileModifiedAt: FILE_MODIFIED_AT, readAt: READ_AT },
    );

    const timedRow = timedSection.tasteSection.preferences[0];
    expect(timedRow).toMatchObject({
      firstSeenAt: "2026-11-28T00:00:00.000Z",
      updatedAt: DISTILLED_AT,
      createdAtSource: TasteTimeSource.Signal,
    });
    expect(timedSection.sectionContext.tp_00000000b001).toMatchObject({
      createdAt: "2026-11-28T00:00:00.000Z",
      updatedAt: DISTILLED_AT,
      createdAtSource: TasteTimeSource.Signal,
      examples: { writtenAt: DISTILLED_AT },
      absorbed: [{ id: "tp_00000000b002", absorbedAt: DISTILLED_AT }],
    });
    expect(timedSection.tasteSection).toMatchObject({
      createdAt: "2026-11-28T00:00:00.000Z",
      createdAtSource: TasteTimeSource.Signal,
      updatedAt: DISTILLED_AT,
    });
  });

  it("never puts a last change before the creation time", () => {
    const timedSection = resolveTasteSectionTimes(
      { preferences: [buildRow({ firstSeenAt: "2026-12-12T00:00:00.000Z" })], distilledAt: DISTILLED_AT },
      {},
      { readAt: READ_AT },
    );

    expect(timedSection.tasteSection.preferences[0].updatedAt).toBe("2026-12-12T00:00:00.000Z");
  });

  it("keeps every recorded time", () => {
    const recordedRow = buildRow({
      createdAt: "2026-11-01T00:00:00.000Z",
      firstSeenAt: "2026-10-20T00:00:00.000Z",
      updatedAt: "2026-11-02T00:00:00.000Z",
    });
    const recordedEntry = buildEntry({ createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-03T00:00:00.000Z" });
    const recordedSection = {
      preferences: [recordedRow],
      distilledAt: DISTILLED_AT,
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-11-03T00:00:00.000Z",
    };

    const timedSection = resolveTasteSectionTimes(recordedSection, { tp_00000000b001: recordedEntry }, { readAt: READ_AT });

    expect(timedSection.tasteSection).toEqual(recordedSection);
    expect(timedSection.sectionContext.tp_00000000b001).toEqual(recordedEntry);
  });
});

describe("rows stored before they carried a creation time", () => {
  it("takes a row's first-seen time as its creation time and keeps both, with the estimate's source", () => {
    const timedSection = resolveTasteSectionTimes(
      {
        preferences: [buildRow({ firstSeenAt: "2026-11-28T00:00:00.000Z", createdAtSource: TasteTimeSource.Signal, updatedAt: DISTILLED_AT })],
        distilledAt: DISTILLED_AT,
      },
      {},
      { readAt: READ_AT },
    );

    expect(timedSection.tasteSection.preferences[0]).toMatchObject({
      createdAt: "2026-11-28T00:00:00.000Z",
      createdAtSource: TasteTimeSource.Signal,
      firstSeenAt: "2026-11-28T00:00:00.000Z",
    });
  });

  it("gives a row created with no supporting signal no first-seen time", () => {
    const timedSection = resolveTasteSectionTimes(
      { preferences: [buildRow({ createdAt: DISTILLED_AT, updatedAt: DISTILLED_AT })], distilledAt: DISTILLED_AT },
      {},
      { readAt: READ_AT },
    );

    expect(timedSection.tasteSection.preferences[0].firstSeenAt).toBeUndefined();
  });
});

describe("resolveTasteFileTimes", () => {
  it("takes the file's modification time, else the read time, and marks the estimate", () => {
    expect(resolveTasteFileTimes({}, FILE_MODIFIED_AT, READ_AT)).toEqual({
      createdAt: FILE_MODIFIED_AT,
      createdAtSource: TasteTimeSource.FileModified,
      updatedAt: FILE_MODIFIED_AT,
    });
    expect(resolveTasteFileTimes({}, undefined, READ_AT)).toEqual({
      createdAt: READ_AT,
      createdAtSource: TasteTimeSource.ReadTime,
      updatedAt: READ_AT,
    });
  });
});

describe("reading a legacy profile", () => {
  let dataDir: string;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-times-"));
    fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
    fs.writeFileSync(
      getTasteProfilePath(dataDir),
      JSON.stringify({ userSection: { preferences: [buildRow()], distilledAt: DISTILLED_AT }, projectSections: {} }),
    );
    fs.writeFileSync(getTasteContextPath(dataDir), JSON.stringify({ userSection: { tp_00000000b001: buildEntry() }, projectSections: {} }));
    const fileTime = new Date(FILE_MODIFIED_AT);
    fs.utimesSync(getTasteProfilePath(dataDir), fileTime, fileTime);
    fs.utimesSync(getTasteContextPath(dataDir), fileTime, fileTime);
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("fills every time on first read, writes them back, and reads the same times again", () => {
    const firstRead = readStoredTaste(dataDir);
    const storedRows = JSON.parse(fs.readFileSync(getTasteProfilePath(dataDir), "utf-8"));

    expect(isStoredTasteTimesResolved(firstRead)).toBe(true);
    expect(firstRead.tasteProfile).toMatchObject({ createdAt: FILE_MODIFIED_AT, createdAtSource: TasteTimeSource.FileModified });
    expect(firstRead.tasteProfile.userSection?.preferences[0].firstSeenAt).toBe("2026-11-28T00:00:00.000Z");
    expect(storedRows.userSection.preferences[0].firstSeenAt).toBe("2026-11-28T00:00:00.000Z");
    expect(storedRows.createdAt).toBe(FILE_MODIFIED_AT);
    expect(readStoredTaste(dataDir)).toEqual(firstRead);
  });
});
