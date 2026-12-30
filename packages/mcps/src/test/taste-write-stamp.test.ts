/** Tests for stamping the times of a profile write: new records, changes, no-op writes and merges. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getTasteContextPath, getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import { foldTasteProfileSections } from "../shared/taste-profile/taste-preference-fold.js";
import { indexTasteSignals } from "../shared/taste-profile/taste-support-derivation.js";
import { joinTasteProfile } from "../shared/taste-profile/taste-context-join.js";
import { clearTasteProfile, readStoredTaste, writeTasteProfileSections } from "../shared/taste-profile/taste-profile-store.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITasteSection,
} from "../shared/taste-profile/types.js";

const FIRST_WRITE_AT = "2026-12-10T00:00:00.000Z";
const SECOND_WRITE_AT = "2026-12-12T00:00:00.000Z";
const DISTILLED_AT = "2026-12-09T00:00:00.000Z";

function buildPreference(overrides: Partial<ITasteJoinedPreference> = {}): ITasteJoinedPreference {
  return {
    subject: TasteSubject.Product,
    statement: "save: bottom-right",
    appliesWhen: "settings forms",
    context: "Reviewer moved the save button",
    evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "move it right", recordedAt: "2026-12-01T00:00:00.000Z" }],
    examples: { follows: "[Cancel] [Save]", breaks: "[Save] [Cancel]" },
    category: TasteCategory.Interaction,
    discipline: TasteDiscipline.WebUi,
    signalCount: 1,
    lastSeenAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function buildSection(preferences: ITasteJoinedPreference[]): ITasteSection<ITasteJoinedPreference> {
  return { preferences: preferences, distilledAt: DISTILLED_AT };
}

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-stamp-"));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function writeFirstPreference(overrides: Partial<ITasteJoinedPreference> = {}): string {
  const writtenTaste = writeTasteProfileSections({ userSection: buildSection([buildPreference(overrides)]) }, dataDir, FIRST_WRITE_AT);
  return writtenTaste.tasteProfile.userSection?.preferences[0].id as string;
}

function rewriteFirstPreference(preferenceId: string, overrides: Partial<ITasteJoinedPreference>) {
  return writeTasteProfileSections(
    { userSection: buildSection([buildPreference({ id: preferenceId, ...overrides })]) },
    dataDir,
    SECOND_WRITE_AT,
  );
}

describe("stamping a profile write", () => {
  it("stamps a new row, its entry, its examples, its section and both files with the write's time", () => {
    const writtenTaste = writeTasteProfileSections({ userSection: buildSection([buildPreference()]) }, dataDir, FIRST_WRITE_AT);
    const writtenRow = writtenTaste.tasteProfile.userSection?.preferences[0];

    expect(writtenRow).toMatchObject({ createdAt: FIRST_WRITE_AT, updatedAt: FIRST_WRITE_AT });
    expect(writtenRow?.firstSeenAt).toBeUndefined();
    expect(writtenTaste.tasteContext.userSection?.[writtenRow?.id as string]).toMatchObject({
      createdAt: FIRST_WRITE_AT,
      updatedAt: FIRST_WRITE_AT,
      examples: { writtenAt: FIRST_WRITE_AT },
    });
    expect(writtenTaste.tasteProfile.userSection).toMatchObject({ createdAt: FIRST_WRITE_AT, updatedAt: FIRST_WRITE_AT });
    expect(JSON.parse(fs.readFileSync(getTasteProfilePath(dataDir), "utf-8"))).toMatchObject({
      createdAt: FIRST_WRITE_AT,
      updatedAt: FIRST_WRITE_AT,
    });
    expect(JSON.parse(fs.readFileSync(getTasteContextPath(dataDir), "utf-8"))).toMatchObject({
      createdAt: FIRST_WRITE_AT,
      updatedAt: FIRST_WRITE_AT,
    });
  });

  it("keeps a new row's earlier seed creation time, refuses one later than the write, and stores first seen as written", () => {
    const seededTaste = writeTasteProfileSections(
      {
        userSection: buildSection([
          buildPreference({ createdAt: "2026-11-01T00:00:00.000Z", firstSeenAt: "2026-10-01T00:00:00.000Z" }),
          buildPreference({ statement: "cancel: left of save", createdAt: "2027-01-01T00:00:00.000Z" }),
        ]),
      },
      dataDir,
      FIRST_WRITE_AT,
    );

    const writtenRows = seededTaste.tasteProfile.userSection?.preferences ?? [];
    expect(writtenRows.map((row) => row.createdAt)).toEqual(["2026-11-01T00:00:00.000Z", FIRST_WRITE_AT]);
    expect(writtenRows.map((row) => row.firstSeenAt)).toEqual(["2026-10-01T00:00:00.000Z", undefined]);
  });

  it("leaves every time as stored when the write changes nothing", () => {
    writeFirstPreference();
    const storedProfileBytes = fs.readFileSync(getTasteProfilePath(dataDir), "utf-8");
    const storedContextBytes = fs.readFileSync(getTasteContextPath(dataDir), "utf-8");

    writeTasteProfileSections({ userSection: buildSection([buildPreference()]) }, dataDir, SECOND_WRITE_AT);

    expect(fs.readFileSync(getTasteProfilePath(dataDir), "utf-8")).toBe(storedProfileBytes);
    expect(fs.readFileSync(getTasteContextPath(dataDir), "utf-8")).toBe(storedContextBytes);
  });

  it("moves a row's updatedAt on a new rule, and never takes the writer's own times", () => {
    const preferenceId = writeFirstPreference();

    const rewrittenTaste = rewriteFirstPreference(preferenceId, {
      statement: "save: bottom-right, primary color",
      createdAt: "2020-01-01T00:00:00.000Z",
      updatedAt: "2020-01-01T00:00:00.000Z",
      examples: { follows: "[Cancel] [Save]", breaks: "[Save] [Cancel]", writtenAt: "2020-01-01T00:00:00.000Z" },
    });

    expect(rewrittenTaste.tasteProfile.userSection?.preferences[0]).toMatchObject({
      createdAt: FIRST_WRITE_AT,
      updatedAt: SECOND_WRITE_AT,
    });
    expect(rewrittenTaste.tasteContext.userSection?.[preferenceId].examples?.writtenAt).toBe(FIRST_WRITE_AT);
    expect(rewrittenTaste.tasteProfile.userSection?.updatedAt).toBe(SECOND_WRITE_AT);
  });

  it("keeps a row's updatedAt on new support, and moves its entry's", () => {
    const preferenceId = writeFirstPreference();

    const rewrittenTaste = rewriteFirstPreference(preferenceId, {
      signalCount: 2,
      lastSeenAt: "2026-12-11T00:00:00.000Z",
      evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "right side again", recordedAt: "2026-12-11T00:00:00.000Z" }],
    });

    expect(rewrittenTaste.tasteProfile.userSection?.preferences[0].updatedAt).toBe(FIRST_WRITE_AT);
    expect(rewrittenTaste.tasteContext.userSection?.[preferenceId].updatedAt).toBe(SECOND_WRITE_AT);
  });

  it("gives a rewritten examples pair a new writtenAt", () => {
    const preferenceId = writeFirstPreference();

    const rewrittenTaste = rewriteFirstPreference(preferenceId, {
      examples: { follows: "[Back] [Save]", breaks: "[Save] [Back]" },
    });

    expect(rewrittenTaste.tasteContext.userSection?.[preferenceId].examples?.writtenAt).toBe(SECOND_WRITE_AT);
  });

  it("stamps a merge: the survivor's updatedAt and the absorbed rule's absorbedAt are the same instant", () => {
    const firstTaste = writeTasteProfileSections(
      {
        userSection: buildSection([
          buildPreference(),
          buildPreference({ statement: "primary button: right", lastSeenAt: "2026-11-25T00:00:00.000Z" }),
        ]),
      },
      dataDir,
      FIRST_WRITE_AT,
    );
    const [survivorRow, absorbedRow] = firstTaste.tasteProfile.userSection?.preferences ?? [];
    const storedTaste = readStoredTaste(dataDir);
    const foldResult = foldTasteProfileSections(
      joinTasteProfile(storedTaste.tasteProfile, storedTaste.tasteContext),
      { userSection: buildSection([]) },
      { retiredPreferenceIds: [], mergedPreferences: [{ preferenceId: absorbedRow.id as string, intoPreferenceId: survivorRow.id as string }] },
      indexTasteSignals([]),
    );

    const mergedTaste = writeTasteProfileSections(foldResult.foldedSections, dataDir, SECOND_WRITE_AT);

    const survivorEntry = mergedTaste.tasteContext.userSection?.[survivorRow.id as string];
    expect(mergedTaste.tasteProfile.userSection?.preferences[0].updatedAt).toBe(SECOND_WRITE_AT);
    expect(survivorEntry?.updatedAt).toBe(SECOND_WRITE_AT);
    expect(survivorEntry?.absorbed).toEqual([{ id: absorbedRow.id, statement: "primary button: right", absorbedAt: SECOND_WRITE_AT }]);
  });

  it("moves only the profile file's updatedAt when a project section is cleared", () => {
    writeTasteProfileSections(
      { userSection: buildSection([buildPreference()]), projectSections: { p1: buildSection([buildPreference()]) } },
      dataDir,
      FIRST_WRITE_AT,
    );

    clearTasteProfile("p1", dataDir);

    const remainingTaste = readStoredTaste(dataDir);
    expect(remainingTaste.tasteProfile.createdAt).toBe(FIRST_WRITE_AT);
    expect(Date.parse(remainingTaste.tasteProfile.updatedAt as string)).toBeGreaterThan(Date.parse(FIRST_WRITE_AT));
    expect(remainingTaste.tasteProfile.userSection?.updatedAt).toBe(FIRST_WRITE_AT);
  });
});
