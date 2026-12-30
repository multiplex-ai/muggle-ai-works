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
import { indexTasteSignals } from "../shared/taste-profile/taste-support-derivation.js";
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
import { resolveTasteSectionTimes } from "../shared/taste-profile/taste-record-times.js";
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
  type ITasteSignal,
  type ITasteSignalIndex,
} from "../shared/taste-profile/types.js";

const FIRST_SEEN_AT = "2026-12-01T00:00:00.000Z";
const EMPTY_JOURNAL: ITasteSignalIndex = indexTasteSignals([]);

function retire(retiredPreferenceIds: string[] = [], mergedPreferences: ITastePreferenceRetirement["mergedPreferences"] = []): ITastePreferenceRetirement {
  return { retiredPreferenceIds: retiredPreferenceIds, mergedPreferences: mergedPreferences };
}

function foldUserSection(
  storedSection: ITasteSection<ITasteJoinedPreference> | null,
  rebuiltSection: ITasteSection<ITasteJoinedPreference>,
  preferenceRetirement: ITastePreferenceRetirement = retire(),
): ITasteSection<ITasteJoinedPreference> {
  return foldTasteSection("user", storedSection, rebuiltSection, preferenceRetirement, EMPTY_JOURNAL).foldedSection;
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
    firstSeenAt: "2026-11-10T00:00:00.000Z",
    repeatCorrectionsByDay: { "2026-11-20": 1 },
    repeatCorrectionCount: 1,
  });

  it("takes the rebuild's wording and filing, and none of the support it sends", () => {
    const rebuiltPreference = buildPreference("Put exported types in types.ts", {
      id: "tp_aaaaaaaaaaaa",
      discipline: TasteDiscipline.Code,
      signalCount: 2,
      firstSeenAt: "2026-12-20T00:00:00.000Z",
      repeatCorrectionsByDay: { "2026-12-25": 9 },
      repeatCorrectionCount: 9,
      evidence: [buildEvidence("2026-11-20T00:00:00.000Z")],
      lastSeenAt: "2026-11-20T00:00:00.000Z",
    });

    const foldedPreference = foldTastePreference(storedPreference, rebuiltPreference, EMPTY_JOURNAL);

    expect(foldedPreference.statement).toBe("Put exported types in types.ts");
    expect(foldedPreference.discipline).toBe(TasteDiscipline.Code);
    expect(foldedPreference).toMatchObject({
      signalCount: 7,
      firstSeenAt: "2026-11-10T00:00:00.000Z",
      lastSeenAt: "2026-11-20T00:00:00.000Z",
      repeatCorrectionsByDay: { "2026-11-20": 1 },
      repeatCorrectionCount: 1,
    });
    expect(foldedPreference.evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-11-20T00:00:00.000Z",
      "2026-11-10T00:00:00.000Z",
    ]);
  });

  it("adds each newly referenced signal once, newer evidence first, capped at three, with the repeat corrections it shows", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
      signalCount: 20,
      evidence: [buildEvidence("2026-12-12T00:00:00.000Z"), buildEvidence("2026-12-10T00:00:00.000Z")],
      lastSeenAt: "2026-12-12T00:00:00.000Z",
    });

    const foldedPreference = foldTastePreference(storedPreference, rebuiltPreference, EMPTY_JOURNAL);
    const refoldedPreference = foldTastePreference(foldedPreference, rebuiltPreference, EMPTY_JOURNAL);

    expect(foldedPreference.signalCount).toBe(9);
    expect(foldedPreference.lastSeenAt).toBe("2026-12-12T00:00:00.000Z");
    expect(foldedPreference.evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-12-12T00:00:00.000Z",
      "2026-12-10T00:00:00.000Z",
      "2026-11-20T00:00:00.000Z",
    ]);
    expect(foldedPreference.repeatCorrectionsByDay).toEqual({ "2026-11-20": 1, "2026-12-10": 1, "2026-12-12": 1 });
    expect(foldedPreference.repeatCorrectionCount).toBe(3);
    expect(refoldedPreference).toMatchObject({ signalCount: 9, repeatCorrectionCount: 3 });
  });

  it("adds a new correction to a day the stored count already holds", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
      evidence: [buildEvidence("2026-11-20T12:00:00.000Z")],
      lastSeenAt: "2026-11-20T12:00:00.000Z",
    });

    expect(foldTastePreference(storedPreference, rebuiltPreference, EMPTY_JOURNAL).repeatCorrectionsByDay).toEqual({ "2026-11-20": 2 });
  });

  it("never lowers a day's stored count when its references show fewer", () => {
    const legacyCountedPreference = { ...storedPreference, repeatCorrectionsByDay: { "2026-11-20": 4 }, repeatCorrectionCount: 4 };

    const foldedPreference = foldTastePreference(legacyCountedPreference, storedPreference, EMPTY_JOURNAL);

    expect(foldedPreference).toMatchObject({ repeatCorrectionsByDay: { "2026-11-20": 4 }, repeatCorrectionCount: 4 });
  });

  it("keeps the stored subject when the rebuild gives none", () => {
    const subjectlessPreference: Partial<ITasteJoinedPreference> = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
    });
    delete subjectlessPreference.subject;
    const writingPreference = { ...storedPreference, subject: TasteSubject.Writing };

    expect(foldTastePreference(writingPreference, subjectlessPreference as ITasteJoinedPreference, EMPTY_JOURNAL).subject).toBe(
      TasteSubject.Writing,
    );
    expect(foldTastePreference(writingPreference, { ...storedPreference, subject: TasteSubject.Product }, EMPTY_JOURNAL).subject).toBe(
      TasteSubject.Product,
    );
  });

  it("counts no approval as a repeat correction, and moves first seen back to an older supporting signal", () => {
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      evidence: [
        buildEvidence("2026-12-12T00:00:00.000Z", TasteSignalKind.ApprovedRequest),
        buildEvidence("2026-11-05T00:00:00.000Z"),
      ],
    });

    const foldedPreference = foldTastePreference(storedPreference, rebuiltPreference, EMPTY_JOURNAL);

    expect(foldedPreference.firstSeenAt).toBe("2026-11-05T00:00:00.000Z");
    expect(foldedPreference.repeatCorrectionsByDay).toEqual({ "2026-11-10": 1, "2026-11-20": 1 });
  });

  it("reads a chat signal's polarity from the journal: a rejection corrects, a pick does not, nor one the journal no longer holds", () => {
    const journaledChoices: ITasteSignal[] = [
      { id: "ts_0000000000c1", kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Rejected, text: "no", recordedAt: "2026-12-05T00:00:00.000Z" },
      { id: "ts_0000000000c2", kind: TasteSignalKind.ChatChoice, polarity: TastePolarity.Preferred, text: "yes", recordedAt: "2026-12-06T00:00:00.000Z" },
    ];
    const rebuiltPreference = buildPreference("Keep types in their own file", {
      id: "tp_aaaaaaaaaaaa",
      signalRefs: [
        { kind: TasteSignalKind.ChatChoice, recordedAt: "2026-12-05T00:00:00.000Z", signalId: "ts_0000000000c1" },
        { kind: TasteSignalKind.ChatChoice, recordedAt: "2026-12-06T00:00:00.000Z", signalId: "ts_0000000000c2" },
        { kind: TasteSignalKind.ChatChoice, recordedAt: "2026-12-07T00:00:00.000Z", signalId: "ts_0000000000c3" },
      ],
    });

    const foldedPreference = foldTastePreference(storedPreference, rebuiltPreference, indexTasteSignals(journaledChoices));

    expect(foldedPreference.repeatCorrectionsByDay).toEqual({ "2026-11-20": 1, "2026-12-05": 1 });
    expect(foldedPreference.signalCount).toBe(10);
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

  it("builds a section from nothing when none is stored, each preference's support from its references", () => {
    const rebuiltSection = buildSection([buildPreference("First lesson")]);

    expect(foldUserSection(null, rebuiltSection)).toEqual({
      ...rebuiltSection,
      preferences: [
        {
          ...rebuiltSection.preferences[0],
          firstSeenAt: "2026-11-20T00:00:00.000Z",
          signalRefs: [{ kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-20T00:00:00.000Z" }],
        },
      ],
    });
  });

  it("lets a new preference's seed count and times only raise what its references give", () => {
    const seededPreferences = foldUserSection(
      null,
      buildSection([
        buildPreference("Seed above references", { signalCount: 5, firstSeenAt: "2026-11-01T00:00:00.000Z" }),
        buildPreference("Seed below references", {
          signalCount: 1,
          firstSeenAt: "2026-12-01T00:00:00.000Z",
          lastSeenAt: "2026-11-01T00:00:00.000Z",
          evidence: [buildEvidence("2026-11-21T00:00:00.000Z"), buildEvidence("2026-11-20T00:00:00.000Z")],
        }),
      ]),
    ).preferences;

    expect(seededPreferences.map((preference) => [preference.statement, preference.signalCount, preference.firstSeenAt, preference.lastSeenAt])).toEqual([
      ["Seed above references", 5, "2026-11-01T00:00:00.000Z", "2026-11-20T00:00:00.000Z"],
      ["Seed below references", 2, "2026-11-20T00:00:00.000Z", "2026-11-21T00:00:00.000Z"],
    ]);
  });

  it("re-derives a stored preference the rebuild left out, so the corrections its references show are counted", () => {
    const uncountedPreference = buildPreference("Uncounted lesson", {
      id: "tp_bbbbbbbbbb01",
      signalCount: 3,
      firstSeenAt: "2026-12-29T00:00:00.000Z",
      evidence: [buildEvidence("2026-12-20T00:00:00.000Z"), buildEvidence("2026-12-10T00:00:00.000Z"), buildEvidence("2026-12-01T00:00:00.000Z")],
    });

    const keptPreference = foldUserSection(buildSection([uncountedPreference]), buildSection([])).preferences[0];

    expect(keptPreference).toMatchObject({
      signalCount: 3,
      firstSeenAt: "2026-12-01T00:00:00.000Z",
      repeatCorrectionsByDay: { "2026-12-10": 1, "2026-12-20": 1 },
      repeatCorrectionCount: 2,
    });
  });

  it("refuses a new preference with no evidence, since it would have no context entry", () => {
    const sectionFold = foldTasteSection(
      "user",
      null,
      buildSection([buildPreference("No support", { evidence: [] })]),
      retire(),
      EMPTY_JOURNAL,
    );

    expect(sectionFold.refusals).toEqual([
      { sectionName: "user", reason: TasteFoldRefusalReason.MissingContext, preferenceRef: "No support" },
    ]);
  });
});

describe("convergence", () => {
  const sharedSignalRef = { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-20T00:00:00.000Z", signalId: "ts_00000000000c" };
  const olderPreference = buildPreference("Name tables in plural", {
    id: "tp_eeeeeeeeeeee",
    signalCount: 3,
    firstSeenAt: "2026-11-01T00:00:00.000Z",
    lastSeenAt: "2026-11-20T00:00:00.000Z",
    repeatCorrectionCount: 2,
    repeatCorrectionsByDay: { "2026-11-10": 1, "2026-11-20": 1 },
    signalRefs: [
      { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-01T00:00:00.000Z", signalId: "ts_00000000000a" },
      { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-10T00:00:00.000Z", signalId: "ts_00000000000b" },
      sharedSignalRef,
    ],
  });
  const newerPreference = buildPreference("Pluralize table names", {
    id: "tp_ffffffffffff",
    signalCount: 2,
    firstSeenAt: "2026-11-15T00:00:00.000Z",
    lastSeenAt: "2026-12-04T00:00:00.000Z",
    repeatCorrectionCount: 3,
    repeatCorrectionsByDay: { "2026-11-20": 1, "2026-12-04": 1, "2026-12-20": 1 },
    signalRefs: [sharedSignalRef, { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-12-04T00:00:00.000Z", signalId: "ts_00000000000d" }],
    evidence: [buildEvidence("2026-12-04T00:00:00.000Z")],
  });

  it("merges under the surviving id: a signal both cite counted once, widest dates, united references, absorbed rule listed", () => {
    const mergedPreference = mergeAbsorbedTastePreference(olderPreference, newerPreference, EMPTY_JOURNAL);

    expect(mergedPreference).toMatchObject({
      id: "tp_eeeeeeeeeeee",
      statement: "Name tables in plural",
      signalCount: 4,
      firstSeenAt: "2026-11-01T00:00:00.000Z",
      lastSeenAt: "2026-12-04T00:00:00.000Z",
      repeatCorrectionCount: 4,
      repeatCorrectionsByDay: { "2026-11-10": 1, "2026-11-20": 1, "2026-12-04": 1, "2026-12-20": 1 },
      absorbed: [{ id: "tp_ffffffffffff", statement: "Pluralize table names" }],
    });
    expect(mergedPreference.evidence.map((evidence) => evidence.recordedAt)).toEqual([
      "2026-12-04T00:00:00.000Z",
      "2026-11-20T00:00:00.000Z",
    ]);
    expect(mergedPreference.signalRefs?.map((signalRef) => signalRef.signalId)).toEqual([
      "ts_00000000000a",
      "ts_00000000000b",
      "ts_00000000000c",
      "ts_00000000000d",
    ]);
  });

  it("folds a merge named by the build and reports it, the absorbed row gone", () => {
    const sectionFold = foldTasteSection(
      "user",
      buildSection([olderPreference, newerPreference]),
      buildSection([buildPreference("tables: plural names", { id: "tp_eeeeeeeeeeee", appliesWhen: "SQL schema", signalCount: 3 })]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
      EMPTY_JOURNAL,
    );

    expect(sectionFold.refusals).toEqual([]);
    expect(sectionFold.foldedSection.preferences.map((preference) => [preference.id, preference.signalCount])).toEqual([
      ["tp_eeeeeeeeeeee", 4],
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
      { evidence: [buildEvidence("2026-12-04T00:00:00.000Z", TasteSignalKind.ChatChoice)], signalRefs: [] },
      TasteFoldRefusalReason.MergeAcrossChatBacking,
    ],
  ])("never merges %s", (_label, absorbedOverrides, refusalReason) => {
    const sectionFold = foldTasteSection(
      "user",
      buildSection([olderPreference, { ...newerPreference, ...absorbedOverrides }]),
      buildSection([]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
      EMPTY_JOURNAL,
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
      EMPTY_JOURNAL,
    );
    const unknownSurvivor = foldTasteSection(
      "user",
      buildSection([olderPreference, newerPreference]),
      buildSection([]),
      retire([], [{ preferenceId: "tp_ffffffffffff", intoPreferenceId: "tp_000000000000" }]),
      EMPTY_JOURNAL,
    );
    const unknownAbsorbed = foldTasteProfileSections(
      { userSection: buildSection([olderPreference]), projectSections: {} },
      { userSection: buildSection([]) },
      retire([], [{ preferenceId: "tp_000000000000", intoPreferenceId: "tp_eeeeeeeeeeee" }]),
      EMPTY_JOURNAL,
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

      const survivor = readLocalJoinedTasteProfile(dataDir).userSection?.preferences[0];
      const [rekeyedApplication] = listTasteApplications(dataDir);
      expect(rekeyedApplication.preferenceId).toBe("tp_eeeeeeeeeeee");
      expect(survivor?.absorbed).toEqual([
        { id: "tp_ffffffffffff", statement: "Pluralize table names", absorbedAt: survivor?.updatedAt },
      ]);
      expect(rekeyedApplication.updatedAt).toBe(survivor?.updatedAt);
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

  it("keeps present ids, replaces duplicate and malformed ones, and leaves times to the time resolver", () => {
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
    expect(identifiedSection.preferences[0].firstSeenAt).toBeUndefined();
    expect(identifiedSection.preferences[3].firstSeenAt).toBe(FIRST_SEEN_AT);
    expect(isSectionIdentityResolved(section)).toBe(false);
    expect(isSectionIdentityResolved(identifiedSection)).toBe(true);
  });

  it("counts a legacy preference's corrections from its first supporting signal, not from the build", () => {
    const legacySection = resolveTasteSectionTimes(resolveSectionPreferenceIdentity(buildSection([buildPreference("Legacy lesson")])), {}, {
      readAt: "2026-12-16T00:00:00.000Z",
    }).tasteSection;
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
