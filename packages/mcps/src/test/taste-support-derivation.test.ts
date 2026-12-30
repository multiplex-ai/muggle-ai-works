/** Tests for the support a profile write derives from the journaled signals a build cites. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getTasteContextPath, getTasteProfilePath, getTasteSignalJournalPath } from "../shared/taste-profile/taste-paths.js";
import {
  readLocalJoinedTasteProfile,
  readLocalTasteProfile,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { appendTasteSignal } from "../shared/taste-profile/taste-signal-journal.js";
import {
  TasteCategory,
  TasteDiscipline,
  TastePolarity,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITasteSignal,
  type TasteSignalInput,
} from "../shared/taste-profile/types.js";

const FIRST_SIGNAL_AT = "2026-12-01T09:00:00.000Z";
const CORRECTION_AT = "2026-12-10T15:00:00.000Z";
const CORRECTION_DAY = "2026-12-10";

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-support-"));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function journal(signalInput: TasteSignalInput): ITasteSignal {
  return appendTasteSignal(signalInput, dataDir);
}

function citing(signal: ITasteSignal, overrides: Partial<ITasteJoinedPreference> = {}): ITasteJoinedPreference {
  return {
    subject: TasteSubject.Product,
    statement: "save: bottom-right",
    appliesWhen: "dialog footers",
    evidence: [{ kind: signal.kind, excerpt: "fixture excerpt", recordedAt: signal.recordedAt }],
    signalRefs: [{ kind: signal.kind, recordedAt: signal.recordedAt, signalId: signal.id }],
    category: TasteCategory.VisualDesign,
    discipline: TasteDiscipline.WebUi,
    signalCount: 1,
    lastSeenAt: signal.recordedAt,
    ...overrides,
  };
}

function writeUserSection(preference: ITasteJoinedPreference): void {
  setLocalTasteProfileSections({ userSection: { preferences: [preference], distilledAt: "2026-12-29T18:00:00.000Z" } }, dataDir);
}

function readOnlyRow() {
  const rows = readLocalTasteProfile(dataDir).userSection?.preferences ?? [];
  expect(rows).toHaveLength(1);
  return rows[0];
}

describe("regression: a corrective signal after the first supporting signal is a repeat correction", () => {
  it.each([
    ["a review comment", { kind: TasteSignalKind.ReviewComment, text: "fixture correction", recordedAt: CORRECTION_AT }],
    [
      "a chat rejection",
      { kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Rejected, text: "fixture rejection", recordedAt: CORRECTION_AT },
    ],
  ])("counts %s once on its UTC day, whatever the build sends, and never twice", (_label, correctionInput) => {
    const firstSignal = journal({ kind: TasteSignalKind.ReviewComment, text: "fixture first", recordedAt: FIRST_SIGNAL_AT });
    const correction = journal(correctionInput as TasteSignalInput);
    writeUserSection(citing(firstSignal));
    const storedId = readOnlyRow().id;

    writeUserSection(
      citing(correction, { id: storedId, signalCount: 9, repeatCorrectionCount: 0, repeatCorrectionsByDay: { "2026-12-11": 5 } }),
    );
    const afterFirstCitation = readOnlyRow();
    writeUserSection(citing(correction, { id: storedId, signalCount: 10, repeatCorrectionsByDay: {} }));
    const afterSecondCitation = readOnlyRow();

    expect(afterFirstCitation.repeatCorrectionsByDay).toEqual({ [CORRECTION_DAY]: 1 });
    expect(afterFirstCitation.repeatCorrectionCount).toBe(1);
    expect(afterFirstCitation.signalCount).toBe(2);
    expect(afterSecondCitation.repeatCorrectionsByDay).toEqual({ [CORRECTION_DAY]: 1 });
    expect(afterSecondCitation.repeatCorrectionCount).toBe(1);
    expect(afterSecondCitation.signalCount).toBe(2);
  });
});

describe("reference identity", () => {
  it("names a signal once whether a build cites it by id, by kind and time, or through an evidence excerpt", () => {
    const journaledSignal = journal({ kind: TasteSignalKind.ReviewComment, text: "fixture comment", recordedAt: FIRST_SIGNAL_AT });

    writeUserSection(
      citing(journaledSignal, {
        signalRefs: [
          { kind: journaledSignal.kind, recordedAt: journaledSignal.recordedAt, signalId: journaledSignal.id },
          { kind: journaledSignal.kind, recordedAt: journaledSignal.recordedAt },
        ],
      }),
    );

    const storedPreference = readLocalJoinedTasteProfile(dataDir).userSection?.preferences[0];
    expect(storedPreference?.signalRefs).toEqual([
      { kind: journaledSignal.kind, recordedAt: journaledSignal.recordedAt, signalId: journaledSignal.id },
    ]);
    expect(storedPreference?.signalCount).toBe(1);
  });

  it("matches a signal journaled before signals had ids by kind and recorded time, and counts it once", () => {
    fs.mkdirSync(path.dirname(getTasteSignalJournalPath(dataDir)), { recursive: true });
    fs.writeFileSync(
      getTasteSignalJournalPath(dataDir),
      `${JSON.stringify({ kind: TasteSignalKind.ReviewComment, text: "fixture legacy comment", recordedAt: FIRST_SIGNAL_AT })}\n`,
    );
    const legacyRef = { kind: TasteSignalKind.ReviewComment, recordedAt: FIRST_SIGNAL_AT };
    const legacyPreference: ITasteJoinedPreference = {
      subject: TasteSubject.Product,
      statement: "save: bottom-right",
      appliesWhen: "dialog footers",
      evidence: [{ ...legacyRef, excerpt: "fixture excerpt" }],
      signalRefs: [legacyRef],
      category: TasteCategory.VisualDesign,
      discipline: TasteDiscipline.WebUi,
      signalCount: 1,
      lastSeenAt: FIRST_SIGNAL_AT,
    };

    writeUserSection(legacyPreference);
    writeUserSection({ ...legacyPreference, id: readOnlyRow().id });

    expect(readOnlyRow().signalCount).toBe(1);
    expect(readLocalJoinedTasteProfile(dataDir).userSection?.preferences[0].signalRefs).toEqual([legacyRef]);
  });
});

describe("backfill on the first write after the upgrade", () => {
  const REBUILT_AT = "2026-12-29T18:00:00.000Z";

  function writeMeasuredShapeProfile(rows: { preferenceId: string; statement: string; citedSignals: ITasteSignal[] }[]): void {
    const profileRows = rows.map((row) => ({
      id: row.preferenceId,
      subject: TasteSubject.Product,
      statement: row.statement,
      appliesWhen: "dialog footers",
      category: TasteCategory.VisualDesign,
      discipline: TasteDiscipline.WebUi,
      signalCount: row.citedSignals.length,
      lastSeenAt: row.citedSignals[row.citedSignals.length - 1].recordedAt,
      firstSeenAt: REBUILT_AT,
      updatedAt: REBUILT_AT,
    }));
    const contextEntries = Object.fromEntries(
      rows.map((row) => [
        row.preferenceId,
        {
          preferenceId: row.preferenceId,
          context: "fixture context",
          evidence: row.citedSignals.map((signal) => ({ kind: signal.kind, excerpt: "fixture excerpt", recordedAt: signal.recordedAt })),
          signalRefs: row.citedSignals.map((signal) => ({ kind: signal.kind, recordedAt: signal.recordedAt, signalId: signal.id })),
          createdAt: REBUILT_AT,
          updatedAt: REBUILT_AT,
        },
      ]),
    );
    const fileTimes = { createdAt: REBUILT_AT, updatedAt: REBUILT_AT };
    fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
    fs.writeFileSync(
      getTasteProfilePath(dataDir),
      JSON.stringify({ ...fileTimes, userSection: { ...fileTimes, distilledAt: REBUILT_AT, preferences: profileRows }, projectSections: {} }),
    );
    fs.writeFileSync(getTasteContextPath(dataDir), JSON.stringify({ ...fileTimes, userSection: contextEntries, projectSections: {} }));
  }

  it("records every correction due from the stored references, with first seen at the earliest one and the old time as creation", () => {
    const reviewedRow = [
      journal({ kind: TasteSignalKind.ReviewComment, text: "fixture first", recordedAt: "2026-12-01T09:00:00.000Z" }),
      journal({ kind: TasteSignalKind.ReviewComment, text: "fixture again", recordedAt: "2026-12-05T09:00:00.000Z" }),
      journal({ kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Rejected, text: "fixture no", recordedAt: "2026-12-08T09:00:00.000Z" }),
    ];
    const approvedRow = [
      journal({ kind: TasteSignalKind.ApprovedRequest, text: "fixture goal", recordedAt: "2026-12-02T09:00:00.000Z" }),
      journal({ kind: TasteSignalKind.E2eFeedback, text: "fixture feedback", recordedAt: "2026-12-06T09:00:00.000Z" }),
      journal({ kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Preferred, text: "fixture yes", recordedAt: "2026-12-07T09:00:00.000Z" }),
    ];
    writeMeasuredShapeProfile([
      { preferenceId: "tp_00000000aa01", statement: "save: bottom-right", citedSignals: reviewedRow },
      { preferenceId: "tp_00000000aa02", statement: "cancel: left of save", citedSignals: approvedRow },
    ]);

    setLocalTasteProfileSections({ userSection: { preferences: [] } }, dataDir);

    const rowsById = new Map((readLocalTasteProfile(dataDir).userSection?.preferences ?? []).map((row) => [row.id, row]));
    expect(rowsById.get("tp_00000000aa01")).toMatchObject({
      createdAt: REBUILT_AT,
      firstSeenAt: "2026-12-01T09:00:00.000Z",
      signalCount: 3,
      repeatCorrectionsByDay: { "2026-12-05": 1, "2026-12-08": 1 },
      repeatCorrectionCount: 2,
    });
    expect(rowsById.get("tp_00000000aa02")).toMatchObject({
      createdAt: REBUILT_AT,
      firstSeenAt: "2026-12-02T09:00:00.000Z",
      signalCount: 3,
      repeatCorrectionsByDay: { "2026-12-06": 1 },
      repeatCorrectionCount: 1,
    });
  });
});
