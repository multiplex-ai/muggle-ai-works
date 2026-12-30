/** Tests for the local taste profile store, its split into rows and context, and its budget check. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import {
  TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS,
  TASTE_EXAMPLE_MAX_CHARACTERS,
  TASTE_SECTION_CHARACTER_BUDGET,
} from "../shared/taste-profile/constants.js";
import { getTasteContextPath, getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import {
  countSectionCharacters,
  describeBudgetViolations,
  findOverBudgetSections,
} from "../shared/taste-profile/taste-profile-budget.js";
import {
  clearTasteProfile,
  findUnpairedTastePreferences,
  isTasteProfileEmpty,
  readStoredTaste,
  readTasteProfile,
  writeTasteProfileSections,
} from "../shared/taste-profile/taste-profile-store.js";
import {
  TasteAllowance,
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  TasteSubject,
  type ITasteEvidence,
  type ITasteJoinedPreference,
  type ITasteSection,
} from "../shared/taste-profile/types.js";
import { TasteProfileSetInputSchema } from "../mcp/local/contracts/taste-profile-schemas.js";

function buildEvidence(excerpt: string = "e"): ITasteEvidence {
  return { kind: TasteSignalKind.ReviewComment, excerpt: excerpt, recordedAt: "2026-11-01T00:00:00.000Z" };
}

function buildSection(statement: string, evidence: ITasteEvidence[] = [buildEvidence()]): ITasteSection<ITasteJoinedPreference> {
  return {
    preferences: [
      {
        statement: statement,
        appliesWhen: "c",
        evidence: evidence,
        subject: TasteSubject.Product,
        category: TasteCategory.Copy,
        discipline: TasteDiscipline.WebUi,
        signalCount: 2,
        lastSeenAt: "2026-11-01T00:00:00.000Z",
      },
    ],
    distilledAt: "2026-11-02T00:00:00.000Z",
  };
}

let dataDir: string;

beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "taste-store-"));
});

afterEach(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("taste profile store", () => {
  it("lives at taste/profile.json under the Muggle home directory", () => {
    expect(getTasteProfilePath(dataDir)).toBe(path.join(dataDir, "taste", "profile.json"));
  });

  it("reads an empty profile when none is stored or the file is corrupt", () => {
    expect(isTasteProfileEmpty(readTasteProfile(dataDir))).toBe(true);
    fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
    fs.writeFileSync(getTasteProfilePath(dataDir), "{not json");
    expect(readTasteProfile(dataDir)).toEqual({ userSection: null, projectSections: {} });
  });

  it("keeps each row's context entry in taste/context.json beside the profile", () => {
    expect(getTasteContextPath(dataDir)).toBe(path.join(dataDir, "taste", "context.json"));
  });

  it("replaces named sections and keeps the others", () => {
    writeTasteProfileSections({ userSection: buildSection("u1"), projectSections: { p1: buildSection("a") } }, dataDir);
    writeTasteProfileSections({ projectSections: { p2: buildSection("b") } }, dataDir);
    writeTasteProfileSections({ projectSections: { p1: buildSection("a2") } }, dataDir);

    const storedProfile = readTasteProfile(dataDir);
    expect(storedProfile.userSection?.preferences[0].statement).toBe("u1");
    expect(storedProfile.projectSections.p1.preferences.map((row) => row.statement)).toEqual(["a2"]);
    expect(Object.keys(storedProfile.projectSections)).toEqual(["p1", "p2"]);
  });

  it("writes rows without context, examples or evidence, and one context entry per row", () => {
    const sectionWithExamples = buildSection("u1");
    sectionWithExamples.preferences[0] = {
      ...sectionWithExamples.preferences[0],
      context: "Reviewer asked for icons on dashboard buttons",
      examples: { follows: "[icon] Save", breaks: "[icon]" },
    };
    writeTasteProfileSections({ userSection: sectionWithExamples }, dataDir);

    const storedRows = JSON.parse(fs.readFileSync(getTasteProfilePath(dataDir), "utf-8"));
    const storedRow = storedRows.userSection.preferences[0];
    expect(storedRow).not.toHaveProperty("evidence");
    expect(storedRow).not.toHaveProperty("examples");
    expect(storedRow).not.toHaveProperty("context");

    const storedContext = JSON.parse(fs.readFileSync(getTasteContextPath(dataDir), "utf-8"));
    expect(storedContext.userSection[storedRow.id]).toEqual({
      preferenceId: storedRow.id,
      context: "Reviewer asked for icons on dashboard buttons",
      examples: { follows: "[icon] Save", breaks: "[icon]", writtenAt: storedRow.updatedAt },
      evidence: [buildEvidence()],
      signalRefs: [{ kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-01T00:00:00.000Z" }],
      createdAt: storedRow.createdAt,
      updatedAt: storedRow.updatedAt,
    });
    expect(findUnpairedTastePreferences(readStoredTaste(dataDir))).toEqual([]);
  });

  it("marks a row chat-backed when any of its signals came from chat", () => {
    writeTasteProfileSections({ userSection: buildSection("chat", [{ ...buildEvidence(), kind: TasteSignalKind.ChatChoice }]) }, dataDir);

    expect(readTasteProfile(dataDir).userSection?.preferences[0].isChatBacked).toBe(true);
  });

  it("names every row without an entry and every entry without a row", () => {
    writeTasteProfileSections({ userSection: buildSection("u1") }, dataDir);
    const storedTaste = readStoredTaste(dataDir);
    const rowId = storedTaste.tasteProfile.userSection?.preferences[0].id as string;

    const withoutEntry = { ...storedTaste, tasteContext: { userSection: {}, projectSections: {} } };
    const withOrphanEntry = {
      ...storedTaste,
      tasteContext: {
        userSection: { ...storedTaste.tasteContext.userSection, tp_0000000000ff: { ...storedTaste.tasteContext.userSection![rowId], preferenceId: "tp_0000000000ff" } },
        projectSections: {},
      },
    };

    expect(findUnpairedTastePreferences(withoutEntry)).toEqual([`user: row ${rowId} has no context entry`]);
    expect(findUnpairedTastePreferences(withOrphanEntry)).toEqual(["user: entry tp_0000000000ff has no row"]);
  });

  it("clears one project's section with its entries, or the whole profile with its context", () => {
    writeTasteProfileSections({ userSection: buildSection("u"), projectSections: { p1: buildSection("a"), p2: buildSection("b") } }, dataDir);

    clearTasteProfile("p1", dataDir);
    expect(Object.keys(readTasteProfile(dataDir).projectSections)).toEqual(["p2"]);
    expect(Object.keys(readStoredTaste(dataDir).tasteContext.projectSections)).toEqual(["p2"]);
    expect(readTasteProfile(dataDir).userSection).not.toBeNull();

    clearTasteProfile(undefined, dataDir);
    expect(fs.existsSync(getTasteProfilePath(dataDir))).toBe(false);
    expect(fs.existsSync(getTasteContextPath(dataDir))).toBe(false);
    expect(isTasteProfileEmpty(readTasteProfile(dataDir))).toBe(true);
  });

  it("reads a preference stored without a discipline as WebUi", () => {
    const { discipline: _omitted, ...legacyPreference } = buildSection("legacy").preferences[0];
    fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
    fs.writeFileSync(
      getTasteProfilePath(dataDir),
      JSON.stringify({
        userSection: { preferences: [legacyPreference], distilledAt: "2026-11-02T00:00:00.000Z" },
        projectSections: { p1: { preferences: [legacyPreference], distilledAt: "2026-11-02T00:00:00.000Z" } },
      }),
    );

    const storedProfile = readTasteProfile(dataDir);
    expect(storedProfile.userSection?.preferences[0].discipline).toBe(TasteDiscipline.WebUi);
    expect(storedProfile.projectSections.p1.preferences[0].discipline).toBe(TasteDiscipline.WebUi);
  });
});

describe("split of a profile in the old shape", () => {
  const unsplitPreference = {
    id: "tp_00000000a001",
    subject: TasteSubject.Writing,
    statement: "Open each email with what the reader gains, in its first sentence",
    appliesWhen: "Outreach emails to prospects",
    evidence: [
      { kind: TasteSignalKind.ChatChoice, excerpt: "lead with the gain", recordedAt: "2026-12-02T10:00:00.000Z" },
      { kind: TasteSignalKind.ReviewComment, excerpt: "say what they get", sourceRef: "o/r#1", recordedAt: "2026-12-01T10:00:00.000Z" },
    ],
    examples: { follows: "Your checkout passes every test.", breaks: "I hope this finds you well." },
    category: TasteCategory.Copy,
    discipline: TasteDiscipline.Email,
    signalCount: 7,
    lastSeenAt: "2026-12-02T10:00:00.000Z",
    firstSeenAt: "2026-11-20T10:00:00.000Z",
    repeatCorrectionCount: 2,
    repeatCorrectionsByDay: { "2026-12-01": 1, "2026-12-02": 1 },
  };

  beforeEach(() => {
    fs.mkdirSync(path.dirname(getTasteProfilePath(dataDir)), { recursive: true });
    fs.writeFileSync(
      getTasteProfilePath(dataDir),
      JSON.stringify({
        userSection: { preferences: [unsplitPreference], distilledAt: "2026-12-03T00:00:00.000Z" },
        projectSections: {},
      }),
    );
  });

  it("splits on first read with ids, counts, dates and repeat corrections unchanged", () => {
    const storedTaste = readStoredTaste(dataDir);
    const { evidence: _evidence, examples: _examples, ...rowFields } = unsplitPreference;

    const distilledAt = "2026-12-03T00:00:00.000Z";
    expect(storedTaste.tasteProfile.userSection?.preferences).toEqual([
      { ...rowFields, isChatBacked: true, createdAt: unsplitPreference.firstSeenAt, updatedAt: distilledAt },
    ]);
    expect(storedTaste.tasteContext.userSection).toEqual({
      tp_00000000a001: {
        preferenceId: "tp_00000000a001",
        context: "Outreach emails to prospects",
        examples: { ...unsplitPreference.examples, writtenAt: distilledAt },
        evidence: unsplitPreference.evidence,
        signalRefs: [
          { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-12-01T10:00:00.000Z" },
          { kind: TasteSignalKind.ChatChoice, recordedAt: "2026-12-02T10:00:00.000Z" },
        ],
        createdAt: unsplitPreference.firstSeenAt,
        updatedAt: distilledAt,
      },
    });
  });

  it("keeps the file before the split as a backup, writes both files, and splits only once", () => {
    const originalBytes = fs.readFileSync(getTasteProfilePath(dataDir), "utf-8");

    readStoredTaste(dataDir);
    readStoredTaste(dataDir);

    const backupNames = fs.readdirSync(path.join(dataDir, "taste")).filter((fileName) => fileName.startsWith("profile.before-split-"));
    expect(backupNames).toHaveLength(1);
    expect(backupNames[0]).toMatch(/^profile\.before-split-\d{8}T\d{6}Z\.json$/);
    expect(fs.readFileSync(path.join(dataDir, "taste", backupNames[0]), "utf-8")).toBe(originalBytes);
    expect(JSON.parse(fs.readFileSync(getTasteProfilePath(dataDir), "utf-8")).userSection.preferences[0]).not.toHaveProperty("evidence");
    expect(findUnpairedTastePreferences(readStoredTaste(dataDir))).toEqual([]);
  });
});

describe("taste section budget", () => {
  it("counts rule and scope only, passes sections at the budget and names those over it", () => {
    const atBudget = buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET - 1), [buildEvidence("e".repeat(300)), buildEvidence(), buildEvidence()]);
    atBudget.preferences[0].examples = { follows: "f".repeat(300), breaks: "b".repeat(300) };
    const overBudget = buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET));

    expect(countSectionCharacters(atBudget)[TasteAllowance.OtherDisciplines]).toBe(TASTE_SECTION_CHARACTER_BUDGET);
    expect(findOverBudgetSections({ userSection: atBudget, projectSections: { p1: atBudget } })).toEqual([]);
    expect(findOverBudgetSections({ userSection: overBudget, projectSections: { p1: overBudget } })).toEqual([
      { sectionName: "user", allowance: TasteAllowance.OtherDisciplines, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 1 },
      { sectionName: "p1", allowance: TasteAllowance.OtherDisciplines, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 1 },
    ]);
  });

  function buildMixedSection(codeStatementLength: number, otherStatementLength: number): ITasteSection<ITasteJoinedPreference> {
    const basePreference = buildSection("x").preferences[0];
    return {
      preferences: [
        { ...basePreference, discipline: TasteDiscipline.Code, statement: "c".repeat(codeStatementLength) },
        { ...basePreference, discipline: TasteDiscipline.General, statement: "o".repeat(otherStatementLength) },
      ],
      distilledAt: "2026-11-02T00:00:00.000Z",
    };
  }

  it("gives Code and every other discipline an allowance of the full budget each", () => {
    const fullStatementLength = TASTE_SECTION_CHARACTER_BUDGET - 1;
    const bothFull = buildMixedSection(fullStatementLength, fullStatementLength);

    expect(countSectionCharacters(bothFull)).toEqual({
      [TasteAllowance.Code]: TASTE_SECTION_CHARACTER_BUDGET,
      [TasteAllowance.OtherDisciplines]: TASTE_SECTION_CHARACTER_BUDGET,
    });
    expect(findOverBudgetSections({ userSection: bothFull })).toEqual([]);
  });

  it("names the allowance that is over and by how much", () => {
    const overCode = buildMixedSection(TASTE_SECTION_CHARACTER_BUDGET, 1);
    const violations = findOverBudgetSections({ userSection: overCode });

    expect(violations).toEqual([
      { sectionName: "user", allowance: TasteAllowance.Code, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 1 },
    ]);
    expect(describeBudgetViolations(violations)).toBe("user (Code, 1 over)");
  });

  it("counts a preference without a discipline with the other disciplines", () => {
    const { discipline: _omitted, ...legacyPreference } = buildSection("legacy").preferences[0];
    const legacySection = { preferences: [legacyPreference], distilledAt: "2026-11-02T00:00:00.000Z" } as ITasteSection;

    expect(countSectionCharacters(legacySection)[TasteAllowance.Code]).toBe(0);
    expect(countSectionCharacters(legacySection)[TasteAllowance.OtherDisciplines]).toBeGreaterThan(0);
  });
});

describe("TasteProfileSetInputSchema", () => {
  const userSectionOf = (tasteSection: unknown) => ({ sections: [tasteSection] });

  it("accepts a user-wide section and a project's section", () => {
    expect(
      TasteProfileSetInputSchema.safeParse({ sections: [buildSection("ok"), { ...buildSection("ok"), projectId: "p1" }] }).success,
    ).toBe(true);
  });

  it("refuses a section named twice", () => {
    expect(TasteProfileSetInputSchema.safeParse({ sections: [buildSection("a"), buildSection("b")] }).success).toBe(false);
    expect(
      TasteProfileSetInputSchema.safeParse({ sections: [{ ...buildSection("a"), projectId: "p1" }, { ...buildSection("b"), projectId: "p1" }] })
        .success,
    ).toBe(false);
  });

  it("round-trips a preference with examples, trimmed, and one without them; evidence may be omitted to keep the stored", () => {
    const withExamples = buildSection("ok");
    withExamples.preferences[0].examples = { follows: "  Saved, shown in green  ", breaks: "Saved!!!" };
    const { evidence: _evidence, ...withoutEvidence } = buildSection("ok").preferences[0];

    const parsedWithExamples = TasteProfileSetInputSchema.parse(userSectionOf(withExamples));
    const parsedWithoutExamples = TasteProfileSetInputSchema.parse(userSectionOf(buildSection("ok")));
    const parsedWithoutEvidence = TasteProfileSetInputSchema.parse(
      userSectionOf({ preferences: [withoutEvidence], distilledAt: "2026-11-02T00:00:00.000Z" }),
    );

    expect(parsedWithExamples.sections[0].preferences[0].examples).toEqual({ follows: "Saved, shown in green", breaks: "Saved!!!" });
    expect(parsedWithoutExamples.sections[0].preferences[0]).not.toHaveProperty("examples");
    expect(parsedWithoutExamples.sections[0]).toEqual({ preferences: buildSection("ok").preferences });
    expect(parsedWithoutEvidence.sections[0].preferences[0].evidence).toEqual([]);
  });

  it("accepts merges and signal references", () => {
    const withSignalRefs = buildSection("ok");
    withSignalRefs.preferences[0].signalRefs = [
      { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-01T00:00:00.000Z", signalId: "ts_0123456789ab" },
    ];
    expect(
      TasteProfileSetInputSchema.safeParse({
        sections: [withSignalRefs],
        mergedPreferences: [{ preferenceId: "tp_000000000002", intoPreferenceId: "tp_000000000001" }],
      }).success,
    ).toBe(true);
  });

  it.each([
    ["an empty follows example", { ...buildSection("ok").preferences[0], examples: { follows: " ", breaks: "b" } }],
    ["an examples pair missing breaks", { ...buildSection("ok").preferences[0], examples: { follows: "f" } }],
    ["an over-long example", { ...buildSection("ok").preferences[0], examples: { follows: "f".repeat(TASTE_EXAMPLE_MAX_CHARACTERS + 1), breaks: "b" } }],
    ["no scope", { ...buildSection("ok").preferences[0], appliesWhen: " " }],
    ["four evidence entries", { ...buildSection("ok").preferences[0], evidence: [1, 2, 3, 4].map(() => buildEvidence()) }],
    [
      "an over-long excerpt",
      { ...buildSection("ok").preferences[0], evidence: [buildEvidence("e".repeat(TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS + 1))] },
    ],
  ])("rejects a preference with %s", (_label, invalidPreference) => {
    const invalidSection = { preferences: [invalidPreference], distilledAt: "2026-11-02T00:00:00.000Z" };
    expect(TasteProfileSetInputSchema.safeParse(userSectionOf(invalidSection)).success).toBe(false);
  });

  it("requires a known discipline on every preference", () => {
    const { discipline: _omitted, ...noDiscipline } = buildSection("x").preferences[0];
    const sectionWith = (preference: unknown) => ({ preferences: [preference], distilledAt: "2026-11-02T00:00:00.000Z" });

    expect(TasteProfileSetInputSchema.safeParse(userSectionOf(sectionWith(noDiscipline))).success).toBe(false);
    expect(TasteProfileSetInputSchema.safeParse(userSectionOf(sectionWith({ ...noDiscipline, discipline: "Pottery" }))).success).toBe(false);
    for (const discipline of Object.values(TasteDiscipline)) {
      expect(TasteProfileSetInputSchema.safeParse(userSectionOf(sectionWith({ ...noDiscipline, discipline: discipline }))).success).toBe(true);
    }
  });

  it("drops the repeat corrections and distilledAt a build sends, keeps seed floors optional, and accepts set-aside signals", () => {
    const sentPreference = {
      ...buildSection("ok").preferences[0],
      repeatCorrectionCount: 3,
      repeatCorrectionsByDay: { "2026-11-01": 3 },
    };
    const { signalCount: _seedCount, lastSeenAt: _seedLastSeenAt, ...unseededPreference } = buildSection("ok").preferences[0];
    const setAsideSignal = { kind: TasteSignalKind.ReviewComment, recordedAt: "2026-11-03T00:00:00.000Z", signalId: "ts_0123456789ab" };

    const parsedWrite = TasteProfileSetInputSchema.parse({
      sections: [{ preferences: [sentPreference, unseededPreference], distilledAt: "2026-11-02T00:00:00.000Z" }],
      setAsideSignals: [setAsideSignal],
    });

    expect(parsedWrite.sections[0]).not.toHaveProperty("distilledAt");
    expect(parsedWrite.sections[0].preferences[0]).not.toHaveProperty("repeatCorrectionCount");
    expect(parsedWrite.sections[0].preferences[0]).not.toHaveProperty("repeatCorrectionsByDay");
    expect(parsedWrite.sections[0].preferences[1]).not.toHaveProperty("signalCount");
    expect(parsedWrite.setAsideSignals).toEqual([setAsideSignal]);
  });

  it("rejects an empty update, an unknown category and a zero signal count", () => {
    expect(TasteProfileSetInputSchema.safeParse({ sections: [] }).success).toBe(false);
    const unknownCategory = { ...buildSection("x"), preferences: [{ ...buildSection("x").preferences[0], category: "Vibes" }] };
    expect(TasteProfileSetInputSchema.safeParse(userSectionOf(unknownCategory)).success).toBe(false);
    const zeroSignals = { ...buildSection("x"), preferences: [{ ...buildSection("x").preferences[0], signalCount: 0 }] };
    expect(TasteProfileSetInputSchema.safeParse(userSectionOf(zeroSignals)).success).toBe(false);
  });
});
