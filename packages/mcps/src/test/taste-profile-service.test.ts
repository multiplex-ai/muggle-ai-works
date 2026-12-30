/** Tests for the taste profile service: the readable copy follows every set, upload and clear. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import {
  getTasteBuildOverflowPath,
  getTasteContextPath,
  getTasteProfilePath,
  getTasteProfileViewPath,
  getTasteUploadStatePath,
} from "../shared/taste-profile/taste-paths.js";
import { screenTasteProfile } from "../shared/taste-profile/taste-profile-screen.js";
import {
  clearLocalTasteProfile,
  commitLocalTasteProfileWrite,
  describeTasteWriteRefusal,
  getLocalTasteProfileOverview,
  planLocalTasteProfileWrite,
  readLocalJoinedTasteProfile,
  recordLocalTasteBuildOverflow,
  recordTasteProfileUploadAndRender,
  resolveLocalTasteContext,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { appendTasteSignal } from "../shared/taste-profile/taste-signal-journal.js";
import { TASTE_SECTION_CHARACTER_BUDGET } from "../shared/taste-profile/constants.js";
import { writeTasteProfileSections } from "../shared/taste-profile/taste-profile-store.js";
import { readTasteUploadState } from "../shared/taste-profile/taste-upload-state-store.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSectionUploadStatus,
  TasteProfileWriteError,
  TasteSignalKind,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITasteSection,
} from "../shared/taste-profile/types.js";

const UPLOADED_AT = "2026-11-03T00:00:00.000Z";

function buildSection(statement: string): ITasteSection<ITasteJoinedPreference> {
  return {
    preferences: [
      {
        subject: TasteSubject.Product,
        statement: statement,
        appliesWhen: "Settings page",
        evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "e", recordedAt: "2026-11-01T00:00:00.000Z" }],
        category: TasteCategory.Copy,
        discipline: TasteDiscipline.WebUi,
        signalCount: 2,
        lastSeenAt: "2026-11-01T00:00:00.000Z",
      },
    ],
    distilledAt: "2026-11-02T00:00:00.000Z",
  };
}

function readView(): string {
  return fs.readFileSync(getTasteProfileViewPath(dataDir), "utf-8");
}

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-service-"));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("taste profile service", () => {
  it("renders profile.md beside profile.json on every set", () => {
    setLocalTasteProfileSections({ userSection: buildSection("Sentence case buttons") }, dataDir);
    expect(getTasteProfileViewPath(dataDir)).toBe(path.join(dataDir, "taste", "profile.md"));
    expect(readView()).toContain("#### Sentence case buttons");
    expect(readView()).toContain("Last uploaded: never uploaded");

    setLocalTasteProfileSections({ projectSections: { p1: buildSection("Plural table names") } }, dataDir);
    expect(readView()).toContain("## Project p1");
  });

  it("leaves profile.md alone when only the store writes", () => {
    writeTasteProfileSections({ userSection: buildSection("u") }, dataDir);
    expect(fs.existsSync(getTasteProfileViewPath(dataDir))).toBe(false);
  });

  it("records an upload, re-renders as matching, then flags a later change", () => {
    setLocalTasteProfileSections({ userSection: buildSection("Roomy forms") }, dataDir);

    recordTasteProfileUploadAndRender(screenTasteProfile(readLocalJoinedTasteProfile(dataDir), false).screenedProfile, UPLOADED_AT, dataDir);
    expect(readTasteUploadState(dataDir).user.uploadedAt).toBe(UPLOADED_AT);
    expect(readView()).toContain(`Last uploaded: ${UPLOADED_AT} — matches uploaded copy`);
    expect(getLocalTasteProfileOverview(dataDir).sectionUploadReports.user).toEqual({
      status: TasteSectionUploadStatus.MatchesUploadedCopy,
      uploadedAt: UPLOADED_AT,
    });

    setLocalTasteProfileSections({ userSection: buildSection("Cramped forms") }, dataDir);
    expect(readView()).toContain(`Last uploaded: ${UPLOADED_AT} — changed since upload`);
  });

  it("re-renders without a project after clearing only that project", () => {
    setLocalTasteProfileSections({ userSection: buildSection("u"), projectSections: { p1: buildSection("a") } }, dataDir);

    clearLocalTasteProfile("p1", dataDir);

    expect(readView()).not.toContain("## Project p1");
    expect(readView()).toContain("## User-wide");
  });

  it("removes profile.json, context.json, profile.md and upload-state.json on a full clear", () => {
    setLocalTasteProfileSections({ userSection: buildSection("u") }, dataDir);
    recordTasteProfileUploadAndRender(screenTasteProfile(readLocalJoinedTasteProfile(dataDir), false).screenedProfile, UPLOADED_AT, dataDir);

    clearLocalTasteProfile(undefined, dataDir);

    expect(fs.existsSync(getTasteProfilePath(dataDir))).toBe(false);
    expect(fs.existsSync(getTasteContextPath(dataDir))).toBe(false);
    expect(fs.existsSync(getTasteProfileViewPath(dataDir))).toBe(false);
    expect(fs.existsSync(getTasteUploadStatePath(dataDir))).toBe(false);
  });

  it("resolves a row's context entry by id, with the journaled signals behind it when asked", () => {
    const journaledSignal = appendTasteSignal(
      { kind: TasteSignalKind.ReviewComment, text: "move save to the right", recordedAt: "2026-11-01T00:00:00.000Z" },
      dataDir,
    );
    setLocalTasteProfileSections({ userSection: buildSection("save: bottom-right") }, dataDir);
    const rowId = getLocalTasteProfileOverview(dataDir).tasteProfile.userSection?.preferences[0].id as string;

    const withoutSignals = resolveLocalTasteContext([rowId, "tp_000000000000"], false, dataDir);
    const withSignals = resolveLocalTasteContext([rowId], true, dataDir);

    expect(Object.keys(withoutSignals)).toEqual(["user"]);
    expect(withoutSignals.user[rowId].entry.context).toBe("Settings page");
    expect(withoutSignals.user[rowId]).not.toHaveProperty("signals");
    expect(withSignals.user[rowId].signals).toEqual([
      {
        signalRef: { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-01T00:00:00.000Z", signalId: journaledSignal.id },
        signal: { ...journaledSignal, discipline: TasteDiscipline.WebUi },
      },
    ]);
  });

  it("refuses a written row off the wording bar, and writes nothing", () => {
    const writePlan = planLocalTasteProfileWrite(
      { userSection: buildSection("Make sure every settings form looks clean and nicely spaced for users") },
      undefined,
      dataDir,
    );

    expect(describeTasteWriteRefusal(writePlan)).toMatchObject({
      error: TasteProfileWriteError.Wording,
      wordingFaults: [
        {
          sectionName: "user",
          problems: ['vague term "clean"'],
        },
      ],
    });
  });

  it("records a build that cannot fit, names it in profile.md, and clears it once a build fits", () => {
    setLocalTasteProfileSections({ userSection: buildSection("save: bottom-right") }, dataDir);
    const overSection = buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET));
    const overPlan = planLocalTasteProfileWrite({ userSection: overSection }, undefined, dataDir);

    expect(describeTasteWriteRefusal(overPlan)?.error).toBe(TasteProfileWriteError.OverBudget);
    recordLocalTasteBuildOverflow(overPlan, dataDir);
    expect(getLocalTasteProfileOverview(dataDir).tasteProfile.userSection?.preferences).toHaveLength(1);
    expect(getLocalTasteProfileOverview(dataDir).buildOverflow?.overBudgetSections).toHaveLength(1);
    expect(readView()).toContain("## Last build did not fit");
    expect(readView()).toMatch(/- user \(other disciplines\): \d+ of 8000 characters, \d+ over/);

    commitLocalTasteProfileWrite(planLocalTasteProfileWrite({ userSection: buildSection("cancel: left of save") }, undefined, dataDir), dataDir);
    expect(fs.existsSync(getTasteBuildOverflowPath(dataDir))).toBe(false);
    expect(readView()).not.toContain("## Last build did not fit");
  });
});
