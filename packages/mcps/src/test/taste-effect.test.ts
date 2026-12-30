/** Tests for taste effect: the local store, the summary, the record tools and the effect section of profile.md. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const dataDirectory = vi.hoisted(() => ({ path: "" }));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => dataDirectory.path }));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

import { allLocalQaTools } from "../mcp/tools/local/index.js";
import { buildTasteEffectSummary } from "../shared/taste-profile/effect/taste-effect-service.js";
import { getTasteApplicationsPath, getTasteEffectDir } from "../shared/taste-profile/effect/taste-effect-paths.js";
import { appendTasteApplications, listTasteApplications } from "../shared/taste-profile/effect/taste-effect-store.js";
import {
  TasteApplicationOutcome,
  TasteConsumer,
  type ITasteApplication,
  type ITasteComparisonResult,
} from "../shared/taste-profile/effect/types.js";
import { getTasteProfileViewPath } from "../shared/taste-profile/taste-paths.js";
import {
  clearLocalTasteProfile,
  readLocalTasteProfile,
  setLocalTasteProfileSections,
} from "../shared/taste-profile/taste-profile-service.js";
import { appendTasteSignal } from "../shared/taste-profile/taste-signal-journal.js";
import {
  TasteCategory,
  TasteDiscipline,
  TasteSignalKind,
  TasteSubject,
  type ITastePreferenceRow,
  type ITasteProfile,
  type ITasteSignalRef,
  type ITasteWrittenSection,
} from "../shared/taste-profile/types.js";

const NOW = new Date("2026-12-14T12:00:00.000Z");
const WORKING_ID = "tp_aaaaaaaaaaaa";
const STRUGGLING_ID = "tp_bbbbbbbbbbbb";

function buildPreference(preferenceId: string, overrides: Partial<ITastePreferenceRow> = {}): ITastePreferenceRow {
  return {
    id: preferenceId,
    subject: TasteSubject.Product,
    statement: `Statement ${preferenceId}`,
    appliesWhen: "Code review",
    evidence: [{ kind: TasteSignalKind.ReviewComment, excerpt: "e", recordedAt: "2026-11-01T00:00:00.000Z" }],
    category: TasteCategory.Naming,
    discipline: TasteDiscipline.Code,
    signalCount: 3,
    lastSeenAt: "2026-11-01T00:00:00.000Z",
    firstSeenAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

function buildProfile(): ITasteProfile {
  return {
    userSection: {
      distilledAt: "2026-12-14T00:00:00.000Z",
      preferences: [
        buildPreference(WORKING_ID, { repeatCorrectionsByDay: { "2026-11-20": 3 }, repeatCorrectionCount: 3 }),
        buildPreference(STRUGGLING_ID, {
          repeatCorrectionsByDay: { "2026-11-25": 1, "2026-12-10": 2 },
          repeatCorrectionCount: 3,
        }),
      ],
    },
    projectSections: {},
  };
}

function journalReviewComment(recordedAt: string): ITasteSignalRef {
  const journaledSignal = appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "fixture comment", recordedAt: recordedAt });
  return { kind: journaledSignal.kind, recordedAt: journaledSignal.recordedAt, signalId: journaledSignal.id };
}

// The write derives repeat corrections from the journal, so the profile cites the corrective signals buildProfile counts.
function buildJournaledSection(): ITasteWrittenSection {
  const firstSignalRef = journalReviewComment("2026-11-01T00:00:00.000Z");
  const citeCorrections = (correctionTimes: readonly string[]): ITasteSignalRef[] => [
    firstSignalRef,
    ...correctionTimes.map((correctionTime) => journalReviewComment(correctionTime)),
  ];
  return {
    preferences: [
      {
        ...buildPreference(WORKING_ID),
        signalRefs: citeCorrections(["2026-11-20T09:00:00.000Z", "2026-11-20T10:00:00.000Z", "2026-11-20T11:00:00.000Z"]),
      },
      {
        ...buildPreference(STRUGGLING_ID),
        signalRefs: citeCorrections(["2026-11-25T09:00:00.000Z", "2026-12-10T09:00:00.000Z", "2026-12-10T10:00:00.000Z"]),
      },
    ],
  };
}

function buildApplication(
  preferenceId: string,
  outcome: TasteApplicationOutcome,
  recordedAt: string = "2026-12-12T00:00:00.000Z",
): ITasteApplication {
  return { preferenceId: preferenceId, consumer: TasteConsumer.CodingAgent, outcome: outcome, recordedAt: recordedAt };
}

function buildComparisonResult(
  preferenceId: string,
  withProfileFollowedCount: number,
  withoutProfileFollowedCount: number,
  comparedAt: string = "2026-12-13T00:00:00.000Z",
): ITasteComparisonResult {
  return {
    preferenceId: preferenceId,
    discipline: TasteDiscipline.Code,
    situationCount: 2,
    withProfileFollowedCount: withProfileFollowedCount,
    withoutProfileFollowedCount: withoutProfileFollowedCount,
    reportPath: `/reports/${comparedAt.slice(0, 10)}.md`,
    comparedAt: comparedAt,
  };
}

describe("buildTasteEffectSummary", () => {
  it("counts the last two weeks' applications and repeat corrections against the two before", () => {
    const effectSummary = buildTasteEffectSummary(
      buildProfile(),
      [
        buildApplication(WORKING_ID, TasteApplicationOutcome.Held),
        buildApplication(WORKING_ID, TasteApplicationOutcome.Applied),
        buildApplication(STRUGGLING_ID, TasteApplicationOutcome.Violated),
        buildApplication(STRUGGLING_ID, TasteApplicationOutcome.Held, "2026-11-01T00:00:00.000Z"),
      ],
      [],
      NOW,
    );

    expect(effectSummary.windowDays).toBe(14);
    expect(effectSummary.appliedPreferenceCount).toBe(2);
    expect(effectSummary.heldCount).toBe(1);
    expect(effectSummary.violatedCount).toBe(1);
    expect(effectSummary.recentRepeatCorrectionCount).toBe(2);
    expect(effectSummary.priorRepeatCorrectionCount).toBe(4);
    expect(effectSummary.lastComparison).toBeUndefined();
    expect(effectSummary.preferenceEffects[STRUGGLING_ID]).toMatchObject({
      applicationCount: 2,
      heldCount: 1,
      violatedCount: 1,
      repeatCorrectionCount: 3,
      recentRepeatCorrectionCount: 2,
      priorRepeatCorrectionCount: 1,
      isNotTakingHold: true,
      isDeadWeight: false,
    });
    expect(effectSummary.preferenceEffects[WORKING_ID].isNotTakingHold).toBe(false);
  });

  it("marks a preference not taking hold only for corrections after the day it entered the profile", () => {
    const profileWithCreationTimes = buildProfile();
    const [workingRow, strugglingRow] = profileWithCreationTimes.userSection?.preferences ?? [];
    strugglingRow.createdAt = "2026-12-10T08:00:00.000Z";
    workingRow.createdAt = "2026-11-01T00:00:00.000Z";
    workingRow.repeatCorrectionsByDay = { "2026-12-11": 1 };
    workingRow.repeatCorrectionCount = 1;

    const effectSummary = buildTasteEffectSummary(profileWithCreationTimes, [], [], NOW);

    expect(effectSummary.preferenceEffects[STRUGGLING_ID]).toMatchObject({ repeatCorrectionCount: 3, isNotTakingHold: false });
    expect(effectSummary.preferenceEffects[WORKING_ID].isNotTakingHold).toBe(true);
  });

  it("reads each preference's newest comparison, marks dead weight, and sums the newest run overall", () => {
    const effectSummary = buildTasteEffectSummary(
      buildProfile(),
      [],
      [
        buildComparisonResult(WORKING_ID, 0, 0, "2026-12-01T00:00:00.000Z"),
        buildComparisonResult(WORKING_ID, 2, 0),
        buildComparisonResult(STRUGGLING_ID, 2, 2),
      ],
      NOW,
    );

    expect(effectSummary.preferenceEffects[WORKING_ID].lastComparisonDifference).toBe(1);
    expect(effectSummary.preferenceEffects[WORKING_ID].isDeadWeight).toBe(false);
    expect(effectSummary.preferenceEffects[STRUGGLING_ID].lastComparisonDifference).toBe(0);
    expect(effectSummary.preferenceEffects[STRUGGLING_ID].isDeadWeight).toBe(true);
    expect(effectSummary.lastComparison).toEqual({
      comparedAt: "2026-12-13T00:00:00.000Z",
      reportPath: "/reports/2026-12-13.md",
      overallDifference: 0.5,
    });
  });
});

describe("local effect store and tools", () => {
  beforeEach(() => {
    dataDirectory.path = fs.mkdtempSync(path.join(os.tmpdir(), "taste-effect-"));
    setLocalTasteProfileSections({ userSection: buildJournaledSection() });
  });

  afterEach(() => {
    fs.rmSync(dataDirectory.path, { recursive: true, force: true });
  });

  async function runTool(toolName: string, input: Record<string, unknown>) {
    const tool = allLocalQaTools.find((localTool) => localTool.name === toolName);
    return tool!.execute({ input: input, correlationId: "test" });
  }

  it("keeps effect data in its own folder, beside the profile and never inside it", () => {
    appendTasteApplications([buildApplication(WORKING_ID, TasteApplicationOutcome.Applied)]);

    expect(getTasteEffectDir()).toBe(path.join(dataDirectory.path, "taste", "effect"));
    expect(getTasteApplicationsPath()).toBe(path.join(dataDirectory.path, "taste", "effect", "applications.jsonl"));
    expect(fs.readFileSync(path.join(dataDirectory.path, "taste", "profile.json"), "utf-8")).not.toContain("Applied");
  });

  it("skips a line that does not parse", () => {
    appendTasteApplications([buildApplication(WORKING_ID, TasteApplicationOutcome.Held)]);
    fs.appendFileSync(getTasteApplicationsPath(), '{"preferenceId":\n');

    expect(listTasteApplications()).toHaveLength(1);
  });

  it("records an application per known id, reports unknown ids, and shows it in profile.md", async () => {
    const toolResult = await runTool("muggle-local-taste-application-record", {
      preferenceIds: [WORKING_ID, WORKING_ID, "tp_000000000000"],
      consumer: TasteConsumer.CodingAgent,
      outcome: TasteApplicationOutcome.Applied,
      ref: "https://github.com/acme/app/pull/7",
    });

    expect(toolResult.isError).toBe(false);
    expect(JSON.parse(toolResult.content)).toEqual({ recordedCount: 1, unknownPreferenceIds: ["tp_000000000000"] });
    expect(listTasteApplications()).toMatchObject([
      { preferenceId: WORKING_ID, consumer: "CodingAgent", outcome: "Applied", ref: "https://github.com/acme/app/pull/7" },
    ]);
    expect(fs.readFileSync(getTasteProfileViewPath(), "utf-8")).toContain("- Applications: 1 (held 0, violated 0)");
  });

  it("refuses an outcome or consumer outside the contract", async () => {
    const applicationTool = allLocalQaTools.find((tool) => tool.name === "muggle-local-taste-application-record")!;

    expect(
      applicationTool.inputSchema.safeParse({ preferenceIds: [WORKING_ID], consumer: "Studio", outcome: "Skipped" }).success,
    ).toBe(false);
    expect(
      applicationTool.inputSchema.safeParse({ preferenceIds: [WORKING_ID], consumer: "Robot", outcome: "Held" }).success,
    ).toBe(false);
  });

  it("records a comparison under the ceiling and links its report from profile.md", async () => {
    const reportPath = path.join(dataDirectory.path, "taste", "effect", "reports", "2026-12-14.md");
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, "# Taste comparison\n");
    const toolResult = await runTool("muggle-local-taste-comparison-record", {
      reportPath: reportPath,
      comparedAt: "2026-12-14T10:00:00.000Z",
      results: [{ preferenceId: WORKING_ID, discipline: "Code", situationCount: 3, withProfileFollowedCount: 3, withoutProfileFollowedCount: 1 }],
    });

    expect(toolResult.isError).toBe(false);
    expect(JSON.parse(toolResult.content).effectSummary.lastComparison.reportPath).toBe(reportPath);
    const viewText = fs.readFileSync(getTasteProfileViewPath(), "utf-8");
    expect(viewText).toContain(`Report: ${reportPath}`);
    expect(viewText).toContain("- Last comparison: +67 points");
  });

  it("refuses a comparison whose report is not on disk, and records nothing", async () => {
    const toolResult = await runTool("muggle-local-taste-comparison-record", {
      reportPath: path.join(dataDirectory.path, "taste", "effect", "reports", "missing.md"),
      results: [{ preferenceId: WORKING_ID, discipline: "Code", situationCount: 1, withProfileFollowedCount: 1, withoutProfileFollowedCount: 0 }],
    });

    expect(toolResult.isError).toBe(true);
    expect(JSON.parse(toolResult.content).error).toBe("REPORT_NOT_FOUND");
    expect(fs.existsSync(path.join(dataDirectory.path, "taste", "effect", "comparisons.jsonl"))).toBe(false);
  });

  it("refuses a comparison over the situation ceiling", async () => {
    const toolResult = await runTool("muggle-local-taste-comparison-record", {
      reportPath: "/reports/x.md",
      results: Array.from({ length: 21 }, () => ({
        preferenceId: WORKING_ID,
        discipline: "Code",
        situationCount: 3,
        withProfileFollowedCount: 1,
        withoutProfileFollowedCount: 1,
      })),
    });

    expect(toolResult.isError).toBe(true);
    expect(toolResult.content).toContain("OVER_SITUATION_CEILING");
  });

  it("returns the effect summary from the get tool", async () => {
    const toolResult = await runTool("muggle-local-taste-profile-get", {});

    expect(JSON.parse(toolResult.content).effectSummary.preferenceEffects[STRUGGLING_ID].repeatCorrectionCount).toBe(3);
  });

  it("clears the effect journals with the whole profile", () => {
    appendTasteApplications([buildApplication(WORKING_ID, TasteApplicationOutcome.Applied)]);

    clearLocalTasteProfile();

    expect(listTasteApplications()).toEqual([]);
    expect(readLocalTasteProfile().userSection).toBeNull();
  });

  it("opens profile.md with the effect summary, and marks a preference that is not taking hold", () => {
    const viewText = fs.readFileSync(getTasteProfileViewPath(), "utf-8");

    expect(viewText.indexOf("## Effect")).toBeLessThan(viewText.indexOf("## User-wide"));
    expect(viewText).toContain("Last comparison: none yet.");
    expect(viewText).toContain(`- Id: ${STRUGGLING_ID}`);
    expect(viewText).toContain("- Subject: Product");
    expect(viewText).toMatch(/Repeat corrections since first seen: 3 \(last two weeks \d, two before \d\)/);
  });
});
