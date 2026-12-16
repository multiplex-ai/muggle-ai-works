/** Tests for folding a rebuilt section into the stored one, convergence merges, preference identity, and repeat corrections. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import {
  foldTastePreference,
  foldTasteProfileSections,
  foldTasteSection,
  mergeAbsorbedTastePreference,
} from "../shared/taste-profile/taste-preference-fold.js";
import {
  createTastePreferenceId,
  isSectionIdentityResolved,
  resolveSectionPreferenceIdentity,
} from "../shared/taste-profile/taste-preference-identity.js";
import { appendTasteApplications, listTasteApplications } from "../shared/taste-profile/effect/taste-effect-store.js";
import { TasteApplicationOutcome, TasteConsumer } from "../shared/taste-profile/effect/types.js";
import {
  planLocalTasteProfileWrite,
  readLocalJoinedTasteProfile,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { readTasteProfile } from "../shared/taste-profile/taste-profile-store.js";
import {
  countRepeatCorrectionsByDay,
  isCorrectiveTasteSignal,
  mergeRepeatCorrectionsByDay,
  sumRepeatCorrections,
} from "../shared/taste-profile/taste-repeat-corrections.js";
import {
  TasteCategory,
  TasteDiscipline,
  TastePolarity,
  TasteSignalKind,
  TasteFoldRefusalReason,
  TasteSubject,
  type ITasteEvidence,
  type ITasteJoinedPreference,
  type ITastePreferenceRetirement,
  type ITasteSection,
} from "../shared/taste-profile/types.js";

const FIRST_SEEN_AT = "2026-12-01T00:00:00.000Z";

function retire(retiredPreferenceIds: string[] = [], mergedPreferences: ITastePreferenceRetirement["mergedPreferences"] = []): ITastePreferenceRetirement {
  return { retiredPreferenceIds: retiredPreferenceIds, mergedPreferences: mergedPreferences };
}

function foldUserSection(
  storedSection: ITasteSection<ITasteJoinedPreference> | null,
  rebuiltSection: ITasteSection<ITasteJoinedPreference>,
  preferenceRetirement: ITastePreferenceRetirement = retire(),
): ITasteSection<ITasteJoinedPreference> {
  return foldTasteSection("user", storedSection, rebuiltSection, preferenceRetirement).foldedSection;
}

function buildEvidence(recordedAt: string, kind: TasteSignalKind = TasteSignalKind.ReviewComment): ITasteEvidence {
  return { kind: kind, excerpt: `said on ${recordedAt}`, recordedAt: recordedAt };
}

function buildPreference(statement: string, overrides: Partial<ITasteJoinedPreference> = {}): ITasteJoinedPreference {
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

function buildSection(
  preferences: ITasteJoinedPreference[],
  distilledAt: string = "2026-12-14T00:00:00.000Z",
): ITasteSection<ITasteJoinedPreference> {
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
    const subjectlessPreference: Partial<ITasteJoinedPreference> = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
    });
    delete subjectlessPreference.subject;
    const writingPreference = { ...storedPreference, subject: TasteSubject.Writing };

    expect(foldTastePreference(writingPreference, subjectlessPreference as ITasteJoinedPreference).subject).toBe(TasteSubject.Writing);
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

    const foldedSection = foldUserSection(buildSection([keptPreference, retiredPreference]), rebuiltSection, retire(["tp_cccccccccccc"]));

    expect(foldedSection.preferences.map((preference) => preference.statement)).toEqual(["Kept lesson", "New lesson"]);
    expect(foldedSection.distilledAt).toBe(rebuiltSection.distilledAt);
  });

  it("matches a rebuilt preference without an id by discipline and statement, keeping the stored id", () => {
    const storedPreference = buildPreference("Primary actions sit bottom-right", { id: "tp_dddddddddddd", signalCount: 4 });
    const rebuiltPreference = buildPreference("  primary actions sit   bottom-right ", { signalCount: 1 });

    const foldedSection = foldUserSection(buildSection([storedPreference]), buildSection([rebuiltPreference]));

    expect(foldedSection.preferences).toHaveLength(1);
    expect(foldedSection.preferences[0].id).toBe("tp_dddddddddddd");
    expect(foldedSection.preferences[0].signalCount).toBe(4);
  });

  it("keeps the stored context, examples and evidence when a rewording sends only the row", () => {
    const storedPreference = buildPreference("Buttons carry an icon and a text label", {
      id: "tp_dddddddddd01",
      context: "Reviewer asked for icons on dashboard toolbar buttons",
      examples: { follows: "[icon] Save", breaks: "[icon]" },
      signalCount: 4,
    });
    const rewordedRow = buildPreference("buttons: icon + label", { id: "tp_dddddddddd01", appliesWhen: "dashboard toolbar", evidence: [], signalCount: 4 });

    const foldedPreference = foldUserSection(buildSection([storedPreference]), buildSection([rewordedRow])).preferences[0];

    expect(foldedPreference.statement).toBe("buttons: icon + label");
    expect(foldedPreference.context).toBe(storedPreference.context);
    expect(foldedPreference.examples).toEqual(storedPreference.examples);
    expect(foldedPreference.evidence).toEqual(storedPreference.evidence);
  });

  it("ranks by signal count, then last seen", () => {
    const foldedSection = foldUserSection(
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
    expect(foldUserSection(null, rebuiltSection)).toEqual(rebuiltSection);
  });

  it("refuses a new preference with no evidence, since it would have no context entry", () => {
    const sectionFold = foldTasteSection("user", null, buildSection([buildPreference("No support", { evidence: [] })]), retire());

    expect(sectionFold.refusals).toEqual([
      { sectionName: "user", reason: TasteFoldRefusalReason.MissingContext, preferenceRef: "No support" },
    ]);
  });
});

describe("convergence", () => {
  const olderPreference = buildPreference("Name tables in plural", {
    id: "tp_eeeeeeeeeeee",
    signalCount: 3,
    firstSeenAt: "2026-11-01T00:00:00.000Z",
    lastSeenAt: "2026-11-20T00:00:00.000Z",
    repeatCorrectionCount: 1,
    repeatCorrectionsByDay: { "2026-11-10": 1 },
    signalRefs: [{ kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-02T00:00:00.000Z", signalId: "ts_00000000000a" }],
  });
  const newerPreference = buildPreference("Pluralize table names", {
    id: "tp_ffffffffffff",
    signalCount: 2,
    firstSeenAt: "2026-11-15T00:00:00.000Z",
    lastSeenAt: "2026-12-04T00:00:00.000Z",
    repeatCorrectionCount: 2,
    repeatCorrectionsByDay: { "2026-11-10": 1, "2026-12-03": 1 },
    evidence: [buildEvidence("2026-12-04T00:00:00.000Z")],
  });

  it("merges under the surviving id: summed support and corrections, widest dates, united references, absorbed rule listed", () => {
    const mergedPreference = mergeAbsorbedTastePreference(olderPreference, newerPreference);

    expect(mergedPreference).toMatchObject({
      id: "tp_eeeeeeeeeeee",
      statement: "Name tables in plural",
      signalCount: 5,
      firstSeenAt: "2026-11-01T00:00:00.000Z",
      lastSeenAt: "2026-12-04T00:00:00.000Z",
      repeatCorrectionCount: 3,
      repeatCorrectionsByDay: { "2026-11-10": 2, "2026-12-03": 1 },
      absorbed: [{ id: "tp_ffffffffffff", statement: "Pluralize table names" }],
    });
    expect(mergedPreference.evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-12-04T00:00:00.000Z",
      "2026-11-20T00:00:00.000Z",
    ]);
    expect(mergedPreference.signalRefs).toEqual(olderPreference.signalRefs);
  });

  it("folds a merge named by the build and reports it, the absorbed row gone", () => {
    const sectionFold = foldTasteSection(
      "user",
      buildSection([olderPreference, newerPreference]),
      buildSection([buildPreference("tables: plural names", { id: "tp_eeeeeeeeeeee", appliesWhen: "SQL schema", signalCount: 3 })]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
    );

    expect(sectionFold.refusals).toEqual([]);
    expect(sectionFold.foldedSection.preferences.map((preference) => [preference.id, preference.signalCount])).toEqual([
      ["tp_eeeeeeeeeeee", 5],
    ]);
    expect(sectionFold.convergences).toEqual([
      {
        sectionName: "user",
        survivorId: "tp_eeeeeeeeeeee",
        absorbed: [{ id: "tp_ffffffffffff", statement: "Pluralize table names" }],
        statementBefore: "Name tables in plural",
        statementAfter: "tables: plural names",
      },
    ]);
  });

  it.each([
    [
      "across disciplines",
      { discipline: TasteDiscipline.Code },
      TasteFoldRefusalReason.MergeAcrossClassification,
    ],
    ["across subjects", { subject: TasteSubject.Writing }, TasteFoldRefusalReason.MergeAcrossClassification],
    [
      "a chat-backed row with one that is not",
      { evidence: [buildEvidence("2026-12-04T00:00:00.000Z", TasteSignalKind.ChatChoice)] },
      TasteFoldRefusalReason.MergeAcrossChatBacking,
    ],
  ])("never merges %s", (_label, absorbedOverrides, refusalReason) => {
    const sectionFold = foldTasteSection(
      "user",
      buildSection([olderPreference, { ...newerPreference, ...absorbedOverrides }]),
      buildSection([]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
    );

    expect(sectionFold.refusals.map((refusal) => refusal.reason)).toEqual([refusalReason]);
    expect(sectionFold.foldedSection.preferences).toHaveLength(2);
  });

  it("refuses a merge whose absorbed id the write still sends, or whose survivor or absorbed id is unknown", () => {
    const stillWritten = foldTasteSection(
      "user",
      buildSection([olderPreference, newerPreference]),
      buildSection([newerPreference]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
    );
    const unknownSurvivor = foldTasteSection(
      "user",
      buildSection([olderPreference, newerPreference]),
      buildSection([]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_000000000000" }]),
    );
    const unknownAbsorbed = foldTasteProfileSections(
      { userSection: buildSection([olderPreference]), projectSections: {} },
      { userSection: buildSection([]) },
      retire([], [{ preferenceId: "tp_000000000000", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
    );

    expect(stillWritten.refusals.map((refusal) => refusal.reason)).toEqual([TasteFoldRefusalReason.MergedPreferenceStillWritten]);
    expect(unknownSurvivor.refusals.map((refusal) => refusal.reason)).toEqual([TasteFoldRefusalReason.UnknownSurvivingPreference]);
    expect(unknownAbsorbed.refusals.map((refusal) => refusal.reason)).toEqual([TasteFoldRefusalReason.UnknownMergedPreference]);
  });

  describe("on a write", () => {
    let dataDir: string;

    beforeEach(() => {
      dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-converge-"));
    });

    afterEach(() => {
      fs.rmSync(dataDir, { recursive: true, force: true });
    });

    it("moves the absorbed id's effect records to the survivor and keeps the absorbed rule in its context entry", () => {
      setLocalTasteProfileSections({ userSection: buildSection([olderPreference, newerPreference]) }, dataDir);
      appendTasteApplications(
        [
          {
            preferenceId: "tp_ffffffffffff",
            consumer: TasteConsumer.CodingAgent,
            outcome: TasteApplicationOutcome.Applied,
            recordedAt: "2026-12-05T00:00:00.000Z",
          },
        ],
        dataDir,
      );

      setLocalTasteProfileSections(
        { userSection: buildSection([]) },
        dataDir,
        retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
      );

      expect(listTasteApplications(dataDir).map((application) => application.preferenceId)).toEqual(["tp_eeeeeeeeeeee"]);
      expect(readLocalJoinedTasteProfile(dataDir).userSection?.preferences[0].absorbed).toEqual([
        { id: "tp_ffffffffffff", statement: "Pluralize table names" },
      ]);
    });

    it("leaves context entries outside the allowance: a section of long evidence and examples fits on rule and scope", () => {
      const heavyPreferences = Array.from({ length: 40 }, (_, preferenceIndex) =>
        buildPreference(`lesson ${preferenceIndex}: one rule`, {
          appliesWhen: "settings page",
          evidence: ["2026-12-03", "2026-12-02", "2026-12-01"].map((recordedDay) => ({
            ...buildEvidence(`${recordedDay}T00:00:00.000Z`),
            excerpt: "x".repeat(300),
          })),
          examples: { follows: "f".repeat(300), breaks: "b".repeat(300) },
        }),
      );

      const writePlan = planLocalTasteProfileWrite({ userSection: buildSection(heavyPreferences) }, retire(), dataDir);

      expect(writePlan.overBudgetSections).toEqual([]);
      expect(writePlan.wordingFaults).toEqual([]);
    });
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

    const foldedSection = foldUserSection(legacySection, buildSection([rebuiltPreference]));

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
      const legacyPreference: Partial<ITasteJoinedPreference> = buildPreference("Legacy lesson");
      delete legacyPreference.subject;
      fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
      fs.writeFileSync(
        getTasteProfilePath(dataDir),
        JSON.stringify({ userSection: buildSection([legacyPreference as ITasteJoinedPreference]), projectSections: {} }),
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
