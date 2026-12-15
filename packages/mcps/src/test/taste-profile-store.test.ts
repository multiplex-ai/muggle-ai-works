/** Tests for the local taste profile store and its budget check. */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import {
  TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS,
  TASTE_SECTION_CHARACTER_BUDGET,
} from "../shared/taste-profile/constants.js";
import { getTasteProfilePath } from "../shared/taste-profile/taste-paths.js";
import {
  countSectionCharacters,
  describeBudgetViolations,
  findOverBudgetSections,
} from "../shared/taste-profile/taste-profile-budget.js";
import {
  clearTasteProfile,
  isTasteProfileEmpty,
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
  type ITasteSection,
} from "../shared/taste-profile/types.js";
import { TasteProfileSetInputSchema } from "../mcp/local/contracts/taste-profile-schemas.js";

function buildEvidence(excerpt: string = "e"): ITasteEvidence {
  return { kind: TasteSignalKind.ReviewComment, excerpt: excerpt, recordedAt: "2026-11-01T00:00:00.000Z" };
}

function buildSection(statement: string, evidence: ITasteEvidence[] = [buildEvidence()]): ITasteSection {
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

  it("replaces named sections and keeps the others", () => {
    writeTasteProfileSections({ userSection: buildSection("u1"), projectSections: { p1: buildSection("a") } }, dataDir);
    writeTasteProfileSections({ projectSections: { p2: buildSection("b") } }, dataDir);
    writeTasteProfileSections({ projectSections: { p1: buildSection("a2") } }, dataDir);

    const storedProfile = readTasteProfile(dataDir);
    expect(storedProfile.userSection).toMatchObject(buildSection("u1"));
    expect(storedProfile.projectSections).toMatchObject({ p1: buildSection("a2"), p2: buildSection("b") });
    expect(Object.keys(storedProfile.projectSections)).toEqual(["p1", "p2"]);
    expect(storedProfile.projectSections.p1.preferences).toHaveLength(1);
  });

  it("clears one project's section, or the whole profile", () => {
    writeTasteProfileSections({ userSection: buildSection("u"), projectSections: { p1: buildSection("a"), p2: buildSection("b") } }, dataDir);

    clearTasteProfile("p1", dataDir);
    expect(Object.keys(readTasteProfile(dataDir).projectSections)).toEqual(["p2"]);
    expect(readTasteProfile(dataDir).userSection).not.toBeNull();

    clearTasteProfile(undefined, dataDir);
    expect(fs.existsSync(getTasteProfilePath(dataDir))).toBe(false);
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

describe("taste section budget", () => {
  it("counts statement, context and evidence, passes sections at the budget and names those over it", () => {
    const atBudget = buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET - 2));
    const overBudget = buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET - 2), [buildEvidence(), buildEvidence()]);

    expect(findOverBudgetSections({ userSection: atBudget, projectSections: { p1: atBudget } })).toEqual([]);
    expect(findOverBudgetSections({ userSection: overBudget, projectSections: { p1: overBudget } })).toEqual([
      { sectionName: "user", allowance: TasteAllowance.OtherDisciplines, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 1 },
      { sectionName: "p1", allowance: TasteAllowance.OtherDisciplines, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 1 },
    ]);
  });

  function buildMixedSection(codeStatementLength: number, otherStatementLength: number): ITasteSection {
    const basePreference = buildSection("x").preferences[0];
    return {
      preferences: [
        { ...basePreference, discipline: TasteDiscipline.Code, statement: "c".repeat(codeStatementLength) },
        { ...basePreference, discipline: TasteDiscipline.General, statement: "o".repeat(otherStatementLength) },
      ],
      distilledAt: "2026-11-02T00:00:00.000Z",
    };
  }

  it("counts examples against the preference's allowance", () => {
    const withExamples = buildSection("x".repeat(TASTE_SECTION_CHARACTER_BUDGET - 8));
    withExamples.preferences[0].examples = { follows: "abc", breaks: "de" };

    expect(countSectionCharacters(withExamples)[TasteAllowance.OtherDisciplines]).toBe(TASTE_SECTION_CHARACTER_BUDGET - 1);
    withExamples.preferences[0].examples = { follows: "abcd", breaks: "de" };
    expect(findOverBudgetSections({ userSection: withExamples })).toEqual([]);
    withExamples.preferences[0].examples = { follows: "abcde", breaks: "de" };
    expect(findOverBudgetSections({ userSection: withExamples })).toEqual([
      { sectionName: "user", allowance: TasteAllowance.OtherDisciplines, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 1 },
    ]);
  });

  it("gives Code and every other discipline an allowance of the full budget each", () => {
    const fullStatementLength = TASTE_SECTION_CHARACTER_BUDGET - 2;
    const bothFull = buildMixedSection(fullStatementLength, fullStatementLength);

    expect(countSectionCharacters(bothFull)).toEqual({
      [TasteAllowance.Code]: TASTE_SECTION_CHARACTER_BUDGET,
      [TasteAllowance.OtherDisciplines]: TASTE_SECTION_CHARACTER_BUDGET,
    });
    expect(findOverBudgetSections({ userSection: bothFull })).toEqual([]);
  });

  it("names the allowance that is over", () => {
    const overCode = buildMixedSection(TASTE_SECTION_CHARACTER_BUDGET, 1);
    const violations = findOverBudgetSections({ userSection: overCode });

    expect(violations).toEqual([
      { sectionName: "user", allowance: TasteAllowance.Code, characterCount: TASTE_SECTION_CHARACTER_BUDGET + 2 },
    ]);
    expect(describeBudgetViolations(violations)).toBe("user (Code)");
  });

  it("counts a preference without a discipline with the other disciplines", () => {
    const { discipline: _omitted, ...legacyPreference } = buildSection("legacy").preferences[0];
    const legacySection = { preferences: [legacyPreference], distilledAt: "2026-11-02T00:00:00.000Z" } as ITasteSection;

    expect(countSectionCharacters(legacySection)[TasteAllowance.Code]).toBe(0);
    expect(countSectionCharacters(legacySection)[TasteAllowance.OtherDisciplines]).toBeGreaterThan(0);
  });
});

describe("TasteProfileSetInputSchema", () => {
  it("accepts a contract-shaped section", () => {
    expect(TasteProfileSetInputSchema.safeParse({ userSection: buildSection("ok") }).success).toBe(true);
  });

  it("round-trips a preference with examples, trimmed, and one without them", () => {
    const withExamples = buildSection("ok");
    withExamples.preferences[0].examples = { follows: "  Saved, shown in green  ", breaks: "Saved!!!" };

    const parsedWithExamples = TasteProfileSetInputSchema.parse({ userSection: withExamples });
    const parsedWithoutExamples = TasteProfileSetInputSchema.parse({ userSection: buildSection("ok") });

    expect(parsedWithExamples.userSection?.preferences[0].examples).toEqual({ follows: "Saved, shown in green", breaks: "Saved!!!" });
    expect(parsedWithoutExamples.userSection?.preferences[0]).not.toHaveProperty("examples");
    expect(parsedWithoutExamples.userSection).toEqual(buildSection("ok"));
  });

  it.each([
    ["an empty follows example", { ...buildSection("ok").preferences[0], examples: { follows: " ", breaks: "b" } }],
    ["an examples pair missing breaks", { ...buildSection("ok").preferences[0], examples: { follows: "f" } }],
    ["no context", { ...buildSection("ok").preferences[0], appliesWhen: " " }],
    ["no evidence", { ...buildSection("ok").preferences[0], evidence: [] }],
    ["four evidence entries", { ...buildSection("ok").preferences[0], evidence: [1, 2, 3, 4].map(() => buildEvidence()) }],
    [
      "an over-long excerpt",
      { ...buildSection("ok").preferences[0], evidence: [buildEvidence("e".repeat(TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS + 1))] },
    ],
  ])("rejects a preference with %s", (_label, invalidPreference) => {
    const invalidSection = { preferences: [invalidPreference], distilledAt: "2026-11-02T00:00:00.000Z" };
    expect(TasteProfileSetInputSchema.safeParse({ userSection: invalidSection }).success).toBe(false);
  });

  it("requires a known discipline on every preference", () => {
    const { discipline: _omitted, ...noDiscipline } = buildSection("x").preferences[0];
    const sectionWith = (preference: unknown) => ({ preferences: [preference], distilledAt: "2026-11-02T00:00:00.000Z" });

    expect(TasteProfileSetInputSchema.safeParse({ userSection: sectionWith(noDiscipline) }).success).toBe(false);
    expect(TasteProfileSetInputSchema.safeParse({ userSection: sectionWith({ ...noDiscipline, discipline: "Pottery" }) }).success).toBe(false);
    for (const discipline of Object.values(TasteDiscipline)) {
      expect(TasteProfileSetInputSchema.safeParse({ userSection: sectionWith({ ...noDiscipline, discipline: discipline }) }).success).toBe(true);
    }
  });

  it("rejects an empty update, an unknown category and a zero signal count", () => {
    expect(TasteProfileSetInputSchema.safeParse({}).success).toBe(false);
    const unknownCategory = { ...buildSection("x"), preferences: [{ ...buildSection("x").preferences[0], category: "Vibes" }] };
    expect(TasteProfileSetInputSchema.safeParse({ userSection: unknownCategory }).success).toBe(false);
    const zeroSignals = { ...buildSection("x"), preferences: [{ ...buildSection("x").preferences[0], signalCount: 0 }] };
    expect(TasteProfileSetInputSchema.safeParse({ userSection: zeroSignals }).success).toBe(false);
  });
});
