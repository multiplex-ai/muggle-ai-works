import { describe, expect, it } from "vitest";

import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { formatTasteEvalPerformanceReport, scoreTasteEvalCheckPerformance } from "../src/performance-score.js";
import { summarizeTasteEvalScenario } from "../src/report.js";
import type { ITasteEvalCheckBudgets, ITasteEvalCheckPerformance, ITasteEvalRepResult, ITasteEvalSuiteResult } from "../src/types.js";

const budgets: ITasteEvalCheckBudgets = { checkMs: 24_000, withinShare: 0.8, checkCostUsd: 0.05 };

function repOf(repIndex: number, checkPerformance?: ITasteEvalCheckPerformance): ITasteEvalRepResult {
  return {
    scenarioName: "design-doc",
    repIndex: repIndex,
    isPassed: true,
    failures: [],
    durationMs: 1_000,
    ...(checkPerformance ? { checkPerformance: checkPerformance } : {}),
  };
}

function checkOf(checkMs: number, judgeCostUsd = 0.01, judgeCallCount = 2): ITasteEvalCheckPerformance {
  return { checkMs: checkMs, judgeCallCount: judgeCallCount, judgeMs: checkMs - 100, judgeCostUsd: judgeCostUsd };
}

function suiteOf(reps: ITasteEvalRepResult[]): ITasteEvalSuiteResult {
  return {
    discipline: TasteDiscipline.Writing,
    runsPerScenario: reps.length,
    passThreshold: 0.8,
    isPassed: true,
    scenarios: [summarizeTasteEvalScenario("design-doc", reps, 0.8)],
  };
}

describe("scoreTasteEvalCheckPerformance", () => {
  it("passes a scenario whose checks finish in time and spend within the budget, with their median, longest and means", () => {
    const score = scoreTasteEvalCheckPerformance(
      [suiteOf([repOf(1, checkOf(5_000)), repOf(2, checkOf(7_000)), repOf(3, checkOf(6_000)), repOf(4, checkOf(30_000)), repOf(5, checkOf(4_000))])],
      budgets,
    );

    expect(score.isWithinBudget).toBe(true);
    expect(score.scenarios).toEqual([
      {
        discipline: TasteDiscipline.Writing,
        scenarioName: "design-doc",
        checkCount: 5,
        withinBudgetCount: 4,
        medianCheckMs: 6_000,
        maxCheckMs: 30_000,
        meanJudgeCallCount: 2,
        meanJudgeCostUsd: expect.closeTo(0.01, 6),
        isWithinBudget: true,
      },
    ]);
  });

  it("fails a scenario when fewer checks than the share finish while the companion waits", () => {
    const score = scoreTasteEvalCheckPerformance(
      [suiteOf([repOf(1, checkOf(5_000)), repOf(2, checkOf(25_000)), repOf(3, checkOf(6_000)), repOf(4, checkOf(30_000)), repOf(5, checkOf(4_000))])],
      budgets,
    );

    expect(score.scenarios[0]).toMatchObject({ withinBudgetCount: 3, isWithinBudget: false });
    expect(score.isWithinBudget).toBe(false);
  });

  it("fails a scenario whose judge calls average more than the spend budget", () => {
    const score = scoreTasteEvalCheckPerformance([suiteOf([repOf(1, checkOf(5_000, 0.04)), repOf(2, checkOf(5_000, 0.08))])], budgets);

    expect(score.scenarios[0]).toMatchObject({ meanJudgeCostUsd: expect.closeTo(0.06, 6), isWithinBudget: false });
  });

  it("scores only the reps that ran a check, and fails a scenario with none", () => {
    const scored = scoreTasteEvalCheckPerformance([suiteOf([repOf(1, checkOf(5_000)), repOf(2)])], budgets);
    const unscored = scoreTasteEvalCheckPerformance([suiteOf([repOf(1), repOf(2)])], budgets);

    expect(scored.scenarios[0]).toMatchObject({ checkCount: 1, withinBudgetCount: 1, isWithinBudget: true });
    expect(unscored.scenarios[0]).toMatchObject({ checkCount: 0, medianCheckMs: 0, maxCheckMs: 0, isWithinBudget: false });
  });
});

describe("formatTasteEvalPerformanceReport", () => {
  it("renders a row per scenario and the budgets it was held to", () => {
    const report = formatTasteEvalPerformanceReport(
      scoreTasteEvalCheckPerformance([suiteOf([repOf(1, checkOf(5_000, 0.0042)), repOf(2, checkOf(7_000, 0.0042))])], budgets),
    );

    expect(report).toContain("| Discipline | Scenario | Within 24.0 s | Check median | Check max | Judge calls | Spend per check |");
    expect(report).toContain("| Writing | design-doc | 2/2 ✅ | 6.0 s | 7.0 s | 2.0 | $0.0042 |");
    expect(report).toContain("at least 80% finish within 24.0 s");
    expect(report).toContain("average at most $0.0500");
  });
});
