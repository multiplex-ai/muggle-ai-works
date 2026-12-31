/** Tests for the artifact check's record in the taste effect: first judgments, missed violations, kept violations and the view. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { buildTasteEffectSummary } from "../shared/taste-profile/effect/taste-effect-service.js";
import { annotateKeptTasteViolations, appendTasteApplications, listTasteApplications } from "../shared/taste-profile/effect/taste-effect-store.js";
import {
  TasteApplicationOutcome,
  TasteConsumer,
  TasteKeptViolationReason,
  type ITasteApplication,
} from "../shared/taste-profile/effect/types.js";
import { renderTasteProfileView } from "../shared/taste-profile/taste-profile-view-renderer.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSubject,
  type ITasteJoinedPreference,
  type ITastePreferenceRow,
  type ITasteProfile,
} from "../shared/taste-profile/types.js";

const NOW = new Date("2026-12-14T12:00:00.000Z");
const PREFERENCE_ID = "tp_cccccccccccc";

function buildPreference(): ITastePreferenceRow {
  return {
    id: PREFERENCE_ID,
    subject: TasteSubject.Text,
    statement: "Open a design doc with the problem",
    appliesWhen: "design docs",
    category: TasteCategory.Content,
    discipline: TasteDiscipline.Writing,
    signalCount: 2,
    lastSeenAt: "2026-11-01T00:00:00.000Z",
    firstSeenAt: "2026-11-01T00:00:00.000Z",
  };
}

function buildProfile(): ITasteProfile {
  return { userSection: { distilledAt: "2026-12-14T00:00:00.000Z", preferences: [buildPreference()] }, projectSections: {} };
}

function judgment(ref: string, outcome: TasteApplicationOutcome, recordedAt: string, overrides: Partial<ITasteApplication> = {}): ITasteApplication {
  return {
    preferenceId: PREFERENCE_ID,
    consumer: TasteConsumer.ArtifactCheck,
    outcome: outcome,
    ref: ref,
    recordedAt: recordedAt,
    artifactDisciplineId: TasteDiscipline.Writing,
    ...overrides,
  };
}

describe("the artifact check in the effect summary", () => {
  it("counts each artifact's first judgment once, a re-check after a fix not at all", () => {
    const summary = buildTasteEffectSummary(
      buildProfile(),
      [
        judgment("/repo/docs/a.md", TasteApplicationOutcome.Violated, "2026-12-10T10:00:00.000Z"),
        judgment("/repo/docs/a.md", TasteApplicationOutcome.Held, "2026-12-10T10:05:00.000Z"),
        judgment("/repo/docs/b.md", TasteApplicationOutcome.Held, "2026-12-11T10:00:00.000Z"),
      ],
      [],
      NOW,
    );

    const preferenceEffect = summary.preferenceEffects[PREFERENCE_ID];
    expect(preferenceEffect.firstJudgmentCount).toBe(2);
    expect(preferenceEffect.firstJudgmentViolatedCount).toBe(1);
    expect(preferenceEffect.isViolatedAtFirstJudgment).toBe(false);
  });

  it("marks a row violated at first judgment in more than half of at least three judgments as not taking hold", () => {
    const summary = buildTasteEffectSummary(
      buildProfile(),
      [
        judgment("/repo/docs/a.md", TasteApplicationOutcome.Violated, "2026-12-10T10:00:00.000Z"),
        judgment("/repo/docs/b.md", TasteApplicationOutcome.Violated, "2026-12-11T10:00:00.000Z"),
        judgment("/repo/docs/c.md", TasteApplicationOutcome.Held, "2026-12-12T10:00:00.000Z"),
      ],
      [],
      NOW,
    );

    expect(summary.preferenceEffects[PREFERENCE_ID].isViolatedAtFirstJudgment).toBe(true);
  });

  it("counts a correction of an artifact the check held as a missed violation, against the artifact's discipline", () => {
    const summary = buildTasteEffectSummary(
      buildProfile(),
      [judgment("https://github.com/o/r/pull/7", TasteApplicationOutcome.Held, "2026-12-10T10:00:00.000Z")],
      [],
      NOW,
      { [PREFERENCE_ID]: [{ recordedAt: "2026-12-11T09:00:00.000Z", sourceRef: "https://github.com/o/r/pull/7#issuecomment-1" }] },
    );

    expect(summary.preferenceEffects[PREFERENCE_ID].missedViolationCount).toBe(1);
    expect(summary.artifactCheck.disciplineRecords[TasteDiscipline.Writing].missedViolationCount).toBe(1);
  });

  it("does not count a correction of another artifact, or one before the held judgment", () => {
    const summary = buildTasteEffectSummary(
      buildProfile(),
      [judgment("/repo/docs/a.md", TasteApplicationOutcome.Held, "2026-12-10T10:00:00.000Z")],
      [],
      NOW,
      {
        [PREFERENCE_ID]: [
          { recordedAt: "2026-12-11T09:00:00.000Z", sourceRef: "/repo/docs/b.md" },
          { recordedAt: "2026-12-09T09:00:00.000Z", sourceRef: "/repo/docs/a.md" },
        ],
      },
    );

    expect(summary.preferenceEffects[PREFERENCE_ID].missedViolationCount).toBe(0);
  });

  it("totals the check's findings and, per discipline, the violations the agent disputed", () => {
    const summary = buildTasteEffectSummary(
      buildProfile(),
      [
        judgment("/repo/docs/a.md", TasteApplicationOutcome.Violated, "2026-12-10T10:00:00.000Z", {
          keptReason: TasteKeptViolationReason.NotAViolation,
          keptNote: "the rule is about design docs",
        }),
        judgment("/repo/docs/b.md", TasteApplicationOutcome.NotObservable, "2026-12-10T11:00:00.000Z"),
        judgment("/repo/src/x.ts", TasteApplicationOutcome.Held, "2026-12-10T12:00:00.000Z", { artifactDisciplineId: TasteDiscipline.Code }),
      ],
      [],
      NOW,
    );

    expect(summary.artifactCheck).toMatchObject({ judgedCount: 3, heldCount: 1, violatedCount: 1, notObservableCount: 1, keptCount: 1 });
    expect(summary.artifactCheck.disciplineRecords[TasteDiscipline.Writing]).toEqual({
      judgedCount: 2,
      violatedCount: 1,
      disputedCount: 1,
      missedViolationCount: 0,
    });
    expect(summary.artifactCheck.disciplineRecords[TasteDiscipline.Code].judgedCount).toBe(1);
  });

  it("shows the check's record in the profile view, per preference and per discipline", () => {
    const summary = buildTasteEffectSummary(
      buildProfile(),
      [judgment("/repo/docs/a.md", TasteApplicationOutcome.Violated, "2026-12-10T10:00:00.000Z")],
      [],
      NOW,
    );
    const joinedPreference: ITasteJoinedPreference = { ...buildPreference(), evidence: [] };
    const viewText = renderTasteProfileView(
      { userSection: { distilledAt: "2026-12-14T00:00:00.000Z", preferences: [joinedPreference] }, projectSections: {} },
      {},
      summary,
    );

    expect(viewText).toContain("- Artifact check, last two weeks: 1 first judgments, 1 violated at first; 0 missed violations");
    expect(viewText).toContain("Artifact check: 1 findings, 0 held, 1 violated, 0 not observable; 0 violations kept with a reason.");
    expect(viewText).toContain("- Writing: 1 findings, 1 violated, 0 disputed, 0 missed violations");
  });
});

describe("annotateKeptTasteViolations", () => {
  let dataDir = "";

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-kept-"));
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("marks only the artifact check's matching Violated application with the reason, keeping it violated", () => {
    const keptJudgment = judgment("/repo/docs/a.md", TasteApplicationOutcome.Violated, "2026-12-10T10:00:00.000Z");
    const otherJudgment = judgment("/repo/docs/b.md", TasteApplicationOutcome.Violated, "2026-12-10T10:00:00.000Z");
    const emailCheck = { ...keptJudgment, consumer: TasteConsumer.EmailCheck };
    appendTasteApplications([keptJudgment, otherJudgment, emailCheck], dataDir);

    annotateKeptTasteViolations(
      [{ preferenceId: PREFERENCE_ID, ref: "/repo/docs/a.md", recordedAt: keptJudgment.recordedAt, keptReason: TasteKeptViolationReason.SessionInstruction, keptNote: "the user asked for it" }],
      "2026-12-10T10:10:00.000Z",
      dataDir,
    );

    const [kept, other, email] = listTasteApplications(dataDir);
    expect(kept).toMatchObject({
      outcome: TasteApplicationOutcome.Violated,
      keptReason: TasteKeptViolationReason.SessionInstruction,
      keptNote: "the user asked for it",
      updatedAt: "2026-12-10T10:10:00.000Z",
    });
    expect(other.keptReason).toBeUndefined();
    expect(email.keptReason).toBeUndefined();
  });
});
