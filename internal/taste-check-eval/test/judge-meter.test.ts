import { describe, expect, it } from "vitest";

import type { ITasteJudgeQuery } from "../../../src/taste-check/types.js";
import { createTasteEvalJudgeMeter, readModelCallCostUsd } from "../src/judge-meter.js";

const query: ITasteJudgeQuery = {
  systemPrompt: "Judge the artifact.",
  outputSchema: {},
  answerKey: "findings",
  input: {},
  images: [],
  runDir: ".",
  timeoutMs: 1_000,
};

describe("createTasteEvalJudgeMeter", () => {
  it("counts and times every call of the judge it wraps, a failed one too", () => {
    const meter = createTasteEvalJudgeMeter();
    const answers = [[{ preferenceId: "tp_a00000000001" }], undefined];
    const meteredJudge = meter.meter(() => answers.shift());

    expect(meteredJudge(query)).toEqual([{ preferenceId: "tp_a00000000001" }]);
    expect(meteredJudge(query)).toBeUndefined();
    expect(meter.tally.judgeCallCount).toBe(2);
    expect(meter.tally.judgeMs).toBeGreaterThanOrEqual(0);
    expect(meter.tally.judgeCostUsd).toBe(0);
  });
});

describe("readModelCallCostUsd", () => {
  it("reads the price JSON output reports", () => {
    expect(readModelCallCostUsd(JSON.stringify({ type: "result", total_cost_usd: 0.0031, structured_output: { findings: [] } }))).toBe(0.0031);
  });

  it("reads the price on the streamed result line", () => {
    const streamedOutput = [
      JSON.stringify({ type: "system", subtype: "init" }),
      JSON.stringify({ type: "result", total_cost_usd: 0.0042, structured_output: { findings: [] } }),
      "",
    ].join("\n");

    expect(readModelCallCostUsd(streamedOutput)).toBe(0.0042);
  });

  it("counts a call that reports no price at zero cost", () => {
    expect(readModelCallCostUsd("Error: not signed in")).toBe(0);
  });
});
