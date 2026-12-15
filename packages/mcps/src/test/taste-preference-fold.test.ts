/** Tests for folding a rebuilt section into the stored one, preference identity, and repeat corrections. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import { foldTastePreference, foldTasteSection } from "../shared/taste-profile/taste-preference-fold.js";
import {
  createTastePreferenceId,
  isSectionIdentityResolved,
  resolveSectionPreferenceIdentity,
} from "../shared/taste-profile/taste-preference-identity.js";
import { countSectionCharacters, trimSectionEvidenceToAllowances } from "../shared/taste-profile/taste-profile-budget.js";
import { foldIntoLocalTasteProfile, setLocalTasteProfileSections } from "../shared/taste-profile/taste-profile-service.js";
import { readTasteProfile } from "../shared/taste-profile/taste-profile-store.js";
import { TASTE_SECTION_CHARACTER_BUDGET } from "../shared/taste-profile/constants.js";
import {
  countRepeatCorrectionsByDay,
  isCorrectiveTasteSignal,
  mergeRepeatCorrectionsByDay,
  sumRepeatCorrections,
} from "../shared/taste-profile/taste-repeat-corrections.js";
import {
  TasteAllowance,
  TasteCategory,
  TasteDiscipline,
  TastePolarity,
  TasteSignalKind,
  TasteSubject,
  type ITasteEvidence,
  type ITastePreference,
  type ITasteSection,
} from "../shared/taste-profile/types.js";

const FIRST_SEEN_AT = "2026-12-01T00:00:00.000Z";

function buildEvidence(recordedAt: string, kind: TasteSignalKind = TasteSignalKind.ReviewComment): ITasteEvidence {
  return { kind: kind, excerpt: `said on ${recordedAt}`, recordedAt: recordedAt };
}

function buildPreference(statement: string, overrides: Partial<ITastePreference> = {}): ITastePreference {
  return {
    statement: statement,
    appliesWhen: "Settings page",
    evidence: [buildEvidence("2026-11-20T00:00:00.000Z")],
    subject: TasteSubject.Product,
    category: TasteCategory.Copy,
    discipline: TasteDiscipline.WebUi,
    signalCount: 1,
    lastSeenAt: "2026-11-20T00:00:00.000Z",
    ...overrides,
  };
}

function buildSection(preferences: ITastePreference[], distilledAt: string = "2026-12-14T00:00:00.000Z"): ITasteSection {
  return { preferences: preferences, distilledAt: distilledAt };
}

describe("foldTastePreference", () => {
  const storedPreference = buildPreference("Keep types in their own file", {
    id: "tp_aaaaaaaaaaaa",
    signalCount: 7,
    evidence: [buildEvidence("2026-11-20T00:00:00.000Z"), buildEvidence("2026-11-10T00:00:00.000Z")],
    lastSeenAt: "2026-11-20T00:00:00.000Z",
    firstSeenAt: FIRST_SEEN_AT,
    repeatCorrectionsByDay: { "2026-12-03": 2 },
    repeatCorrectionCount: 2,
  });

  it("takes the rebuild's wording and filing but never its smaller support", () => {
    const rebuiltPreference = buildPreference("Put exported types in types.ts", {
      id: "tp_aaaaaaaaaaaa",
      discipline: TasteDiscipline.Code,
      signalCount: 2,
      evidence: [buildEvidence("2026-11-20T00:00:00.000Z")],
      lastSeenAt: "2026-11-20T00:00:00.000Z",
    });

    const foldedPreference = foldTastePreference(storedPreference, rebuiltPreference);

    expect(foldedPreference.statement).toBe("Put exported types in types.ts");
    expect(foldedPreference.discipline).toBe(TasteDiscipline.Code);
    expect(foldedPreference.signalCount).toBe(7);
    expect(foldedPreference.evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-11-20T00:00:00.000Z",
      "2026-11-10T00:00:00.000Z",
    ]);
    expect(foldedPreference.firstSeenAt).toBe(FIRST_SEEN_AT);
    expect(foldedPreference.repeatCorrectionCount).toBe(2);
  });

  it("adds new support: a larger count, newer evidence first, capped at three, and repeat corrections it carries", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
      signalCount: 9,
      evidence: [buildEvidence("2026-12-12T00:00:00.000Z"), buildEvidence("2026-12-10T00:00:00.000Z")],
      lastSeenAt: "2026-12-12T00:00:00.000Z",
    });

    const foldedPreference = foldTastePreference(storedPreference, rebuiltPreference);

    expect(foldedPreference.signalCount).toBe(9);
    expect(foldedPreference.lastSeenAt).toBe("2026-12-12T00:00:00.000Z");
    expect(foldedPreference.evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-12-12T00:00:00.000Z",
      "2026-12-10T00:00:00.000Z",
      "2026-11-20T00:00:00.000Z",
    ]);
    expect(foldedPreference.repeatCorrectionsByDay).toEqual({ "2026-12-03": 2, "2026-12-10": 1, "2026-12-12": 1 });
    expect(foldedPreference.repeatCorrectionCount).toBe(4);
  });

  it("adds a new correction to a day the stored count already holds", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
      evidence: [buildEvidence("2026-12-03T12:00:00.000Z")],
      lastSeenAt: "2026-12-03T12:00:00.000Z",
    });

    expect(foldTastePreference(storedPreference, rebuiltPreference).repeatCorrectionsByDay).toEqual({ "2026-12-03": 3 });
  });

  it("keeps the rebuild's own count for a day when it already counted the new correction", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
      evidence: [buildEvidence("2026-12-03T12:00:00.000Z")],
      repeatCorrectionsByDay: { "2026-12-03": 3 },
    });

    expect(foldTastePreference(storedPreference, rebuiltPreference).repeatCorrectionsByDay).toEqual({ "2026-12-03": 3 });
  });

  it("keeps the stored subject when the rebuild gives none", () => {
    const subjectlessPreference: Partial<ITastePreference> = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
    });
    delete subjectlessPreference.subject;
    const writingPreference = { ...storedPreference, subject: TasteSubject.Writing };

    expect(foldTastePreference(writingPreference, subjectlessPreference as ITastePreference).subject).toBe(TasteSubject.Writing);
    expect(foldTastePreference(writingPreference, { ...storedPreference, subject: TasteSubject.Product }).subject).toBe(
      TasteSubject.Product,
    );
  });

  it("does not count approving evidence or evidence older than the preference as repeat corrections", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      evidence: [
        buildEvidence("2026-12-12T00:00:00.000Z", TasteSignalKind.ApprovedRequest),
        buildEvidence("2026-11-25T00:00:00.000Z"),
      ],
    });

    expect(foldTastePreference(storedPreference, rebuiltPreference).repeatCorrectionsByDay).toEqual({ "2026-12-03": 2 });
  });
});

describe("foldTasteSection", () => {
  it("keeps a stored preference the rebuild left out, and drops only retired ones", () => {
    const keptPreference = buildPreference("Kept lesson", { id: "tp_bbbbbbbbbbbb", signalCount: 5 });
    const retiredPreference = buildPreference("Overturned lesson", { id: "tp_cccccccccccc", signalCount: 3 });
    const rebuiltSection = buildSection([buildPreference("New lesson", { signalCount: 1 })]);

    const foldedSection = foldTasteSection(buildSection([keptPreference, retiredPreference]), rebuiltSection, [
      "tp_cccccccccccc",
    ]);

    expect(foldedSection.preferences.map((preference) => preference.statement)).toEqual(["Kept lesson", "New lesson"]);
    expect(foldedSection.distilledAt).toBe(rebuiltSection.distilledAt);
  });

  it("matches a rebuilt preference without an id by discipline and statement, keeping the stored id", () => {
    const storedPreference = buildPreference("Primary actions sit bottom-right", { id: "tp_dddddddddddd", signalCount: 4 });
    const rebuiltPreference = buildPreference("  primary actions sit   bottom-right ", { signalCount: 1 });

    const foldedSection = foldTasteSection(buildSection([storedPreference]), buildSection([rebuiltPreference]));

    expect(foldedSection.preferences).toHaveLength(1);
    expect(foldedSection.preferences[0].id).toBe("tp_dddddddddddd");
    expect(foldedSection.preferences[0].signalCount).toBe(4);
  });

  it("keeps the older id on a merge: the merged preference carries it and the other is retired", () => {
    const olderPreference = buildPreference("Name tables in plural", { id: "tp_eeeeeeeeeeee", signalCount: 3 });
    const newerPreference = buildPreference("Pluralize table names", { id: "tp_ffffffffffff", signalCount: 2 });
    const mergedPreference = buildPreference("Name tables in plural", { id: "tp_eeeeeeeeeeee", signalCount: 5 });

    const foldedSection = foldTasteSection(
      buildSection([olderPreference, newerPreference]),
      buildSection([mergedPreference]),
      ["tp_ffffffffffff"],
    );

    expect(foldedSection.preferences.map((preference) => [preference.id, preference.signalCount])).toEqual([
      ["tp_eeeeeeeeeeee", 5],
    ]);
  });

  it("ranks by signal count, then last seen", () => {
    const foldedSection = foldTasteSection(
      buildSection([buildPreference("Stored strong", { id: "tp_111111111111", signalCount: 6 })]),
      buildSection([
        buildPreference("New older", { signalCount: 2, lastSeenAt: "2026-12-01T00:00:00.000Z" }),
        buildPreference("New newer", { signalCount: 2, lastSeenAt: "2026-12-05T00:00:00.000Z" }),
      ]),
    );

    expect(foldedSection.preferences.map((preference) => preference.statement)).toEqual([
      "Stored strong",
      "New newer",
      "New older",
    ]);
  });

  it("builds a section from nothing when none is stored", () => {
    const rebuiltSection = buildSection([buildPreference("First lesson")]);
    expect(foldTasteSection(null, rebuiltSection)).toEqual(rebuiltSection);
  });
});

describe("preference identity", () => {
  it("derives the same well-formed id from the same content", () => {
    const preference = buildPreference("Use kebab-case routes");
    const firstId = createTastePreferenceId(preference, new Set());

    expect(firstId).toMatch(/^tp_[0-9a-f]{12}$/);
    expect(createTastePreferenceId(preference, new Set())).toBe(firstId);
    expect(createTastePreferenceId(preference, new Set([firstId]))).not.toBe(firstId);
  });

  it("keeps present ids, replaces duplicate and malformed ones, and stamps a missing first-seen with the last-seen time", () => {
    const section = buildSection([
      buildPreference("a", { id: "tp_aaaaaaaaaaaa" }),
      buildPreference("b", { id: "tp_aaaaaaaaaaaa" }),
      buildPreference("c", { id: "not-an-id" }),
      buildPreference("d", { firstSeenAt: FIRST_SEEN_AT }),
    ]);

    const identifiedSection = resolveSectionPreferenceIdentity(section);
    const identifiedIds = identifiedSection.preferences.map((preference) => preference.id);

    expect(identifiedIds[0]).toBe("tp_aaaaaaaaaaaa");
    expect(new Set(identifiedIds).size).toBe(4);
    identifiedIds.forEach((preferenceId) => expect(preferenceId).toMatch(/^tp_[0-9a-f]{12}$/));
    expect(identifiedSection.preferences[0].firstSeenAt).toBe("2026-11-20T00:00:00.000Z");
    expect(identifiedSection.preferences[3].firstSeenAt).toBe(FIRST_SEEN_AT);
    expect(isSectionIdentityResolved(section)).toBe(false);
    expect(isSectionIdentityResolved(identifiedSection)).toBe(true);
  });

  it("stamps a missing first-seen with the section's distilledAt when the last-seen time is later", () => {
    const section = buildSection([buildPreference("a", { lastSeenAt: "2026-12-20T00:00:00.000Z" })]);

    expect(resolveSectionPreferenceIdentity(section).preferences[0].firstSeenAt).toBe(section.distilledAt);
  });

  it("counts a legacy preference's corrections given after its last support at the build, not from the build", () => {
    const legacySection = resolveSectionPreferenceIdentity(buildSection([buildPreference("Legacy lesson")]));
    const rebuiltPreference = buildPreference("Legacy lesson", {
      evidence: [buildEvidence("2026-12-02T00:00:00.000Z")],
      lastSeenAt: "2026-12-02T00:00:00.000Z",
    });

    const foldedSection = foldTasteSection(legacySection, buildSection([rebuiltPreference]));

    expect(foldedSection.preferences[0].repeatCorrectionsByDay).toEqual({ "2026-12-02": 1 });
  });

  describe("migration of a legacy stored profile", () => {
    let dataDir: string;

    beforeEach(() => {
      dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-identity-"));
    });

    afterEach(() => {
      fs.rmSync(dataDir, { recursive: true, force: true });
    });

    it("assigns ids on first read, stores them, and reads the same ids again", () => {
      const legacyPreference: Partial<ITastePreference> = buildPreference("Legacy lesson");
      delete legacyPreference.subject;
      fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
      fs.writeFileSync(
        getTasteProfilePath(dataDir),
        JSON.stringify({ userSection: buildSection([legacyPreference as ITastePreference]), projectSections: {} }),
      );

      const firstReadId = readTasteProfile(dataDir).userSection?.preferences[0].id;
      const storedProfile = JSON.parse(fs.readFileSync(getTasteProfilePath(dataDir), "utf-8"));

      expect(firstReadId).toMatch(/^tp_[0-9a-f]{12}$/);
      expect(storedProfile.userSection.preferences[0].id).toBe(firstReadId);
      expect(readTasteProfile(dataDir).userSection?.preferences[0].id).toBe(firstReadId);
    });
  });
});

describe("repeat corrections", () => {
  it("counts review comments, E2E feedback and chat rejections, never approvals or chat picks", () => {
    expect(isCorrectiveTasteSignal({ kind: TasteSignalKind.ReviewComment })).toBe(true);
    expect(isCorrectiveTasteSignal({ kind: TasteSignalKind.E2eFeedback })).toBe(true);
    expect(isCorrectiveTasteSignal({ kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Rejected })).toBe(true);
    expect(isCorrectiveTasteSignal({ kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Preferred })).toBe(false);
    expect(isCorrectiveTasteSignal({ kind: TasteSignalKind.ApprovedRequest })).toBe(false);
  });

  it("counts per day only the corrective signals given after the preference existed", () => {
    const correctionsByDay = countRepeatCorrectionsByDay(
      [
        { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-30T00:00:00.000Z" },
        { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-12-04T09:00:00.000Z" },
        { kind: TasteSignalKind.E2eFeedback, recordedAt: "2026-12-04T18:00:00.000Z" },
        { kind: TasteSignalKind.ApprovedRequest, recordedAt: "2026-12-05T00:00:00.000Z" },
      ],
      FIRST_SEEN_AT,
    );

    expect(correctionsByDay).toEqual({ "2026-12-04": 2 });
  });

  it("merges two counts by the larger per day and sums a span of days", () => {
    const mergedCorrections = mergeRepeatCorrectionsByDay({ "2026-12-01": 2, "2026-12-02": 1 }, { "2026-12-02": 3 });

    expect(mergedCorrections).toEqual({ "2026-12-01": 2, "2026-12-02": 3 });
    expect(sumRepeatCorrections(mergedCorrections)).toBe(5);
    expect(sumRepeatCorrections(mergedCorrections, "2026-12-02", "2026-12-14")).toBe(3);
  });
});

describe("evidence trim to fit an allowance", () => {
  const longExcerpt = "x".repeat(250);

  function buildHeavyPreference(statement: string, signalCount: number): ITastePreference {
    return buildPreference(statement, {
      signalCount: signalCount,
      evidence: ["2026-12-03", "2026-12-02", "2026-12-01"].map((recordedDay) => ({
        ...buildEvidence(`${recordedDay}T00:00:00.000Z`),
        excerpt: longExcerpt,
      })),
    });
  }

  function buildHeavySection(preferenceCount: number): ITasteSection {
    return buildSection(
      Array.from({ length: preferenceCount }, (_, preferenceIndex) =>
        buildHeavyPreference(`Lesson ${preferenceIndex}`, preferenceCount - preferenceIndex),
      ),
    );
  }

  it("drops the oldest evidence of the lowest-ranked preferences until the allowance fits, keeping every lesson", () => {
    const heavySection = buildHeavySection(12);
    expect(countSectionCharacters(heavySection)[TasteAllowance.OtherDisciplines]).toBeGreaterThan(TASTE_SECTION_CHARACTER_BUDGET);

    const trimmedSection = trimSectionEvidenceToAllowances(heavySection);

    expect(countSectionCharacters(trimmedSection)[TasteAllowance.OtherDisciplines]).toBeLessThanOrEqual(TASTE_SECTION_CHARACTER_BUDGET);
    expect(trimmedSection.preferences).toHaveLength(12);
    expect(trimmedSection.preferences.map((preference) => preference.signalCount)).toEqual(
      heavySection.preferences.map((preference) => preference.signalCount),
    );
    expect(trimmedSection.preferences[0].evidence).toHaveLength(3);
    expect(trimmedSection.preferences[11].evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-12-03T00:00:00.000Z",
      "2026-12-02T00:00:00.000Z",
    ]);
  });

  it("leaves a section that fits untouched and never drops a preference's last evidence entry", () => {
    const fittingSection = buildHeavySection(2);
    expect(trimSectionEvidenceToAllowances(fittingSection)).toEqual(fittingSection);

    const hopelessSection = buildSection(
      Array.from({ length: 40 }, (_, preferenceIndex) => buildHeavyPreference(`Lesson ${preferenceIndex}`, 1)),
    );
    trimSectionEvidenceToAllowances(hopelessSection).preferences.forEach((preference) =>
      expect(preference.evidence).toHaveLength(1),
    );
  });

  describe("on a write", () => {
    let dataDir: string;

    beforeEach(() => {
      dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-trim-"));
    });

    afterEach(() => {
      fs.rmSync(dataDir, { recursive: true, force: true });
    });

    it("keeps every stored lesson when a rebuild's evidence would push the folded section over", () => {
      setLocalTasteProfileSections({ userSection: buildHeavySection(6) }, dataDir);
      const rebuiltSection = buildSection(
        Array.from({ length: 6 }, (_, preferenceIndex) => buildHeavyPreference(`New lesson ${preferenceIndex}`, 1)),
      );

      const foldedSection = foldIntoLocalTasteProfile({ userSection: rebuiltSection }, [], dataDir).userSection!;

      expect(foldedSection.preferences).toHaveLength(12);
      expect(countSectionCharacters(foldedSection)[TasteAllowance.OtherDisciplines]).toBeLessThanOrEqual(TASTE_SECTION_CHARACTER_BUDGET);
    });
  });
});
