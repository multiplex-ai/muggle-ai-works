/** Counts, times and prices the judge calls of one rep's check. */

import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";

import { askSmallModel, listModelEnvelopes } from "../../../src/taste-capture/model-extraction.js";
import type { ModelCommandRunner } from "../../../src/taste-capture/types.js";
import type { ITasteEvalJudgeMeter, ITasteEvalJudgeTally } from "./types.js";

/**
 * What one `claude -p` call cost, read from its result envelope.
 * @param stdout - The call's standard output.
 * @returns The call's price in dollars; 0 when it reports none.
 */
export function readModelCallCostUsd(stdout: string): number {
  const costUsd = listModelEnvelopes(stdout)
    .map((envelope) => envelope.total_cost_usd)
    .find((reportedCost) => typeof reportedCost === "number");
  return typeof costUsd === "number" ? costUsd : 0;
}

/**
 * A meter for one rep, its tally at zero.
 * @returns The meter.
 */
export function createTasteEvalJudgeMeter(): ITasteEvalJudgeMeter {
  const tally: ITasteEvalJudgeTally = { judgeCallCount: 0, judgeMs: 0, judgeCostUsd: 0 };
  const runPricedModelCommand: ModelCommandRunner = (executable, args, options) => {
    const outcome = spawnSync(executable, args, { ...options, windowsHide: true });
    tally.judgeCostUsd += readModelCallCostUsd(outcome.stdout ?? "");
    return { status: outcome.status, stdout: outcome.stdout ?? "", ...(outcome.error ? { error: outcome.error } : {}) };
  };
  return {
    tally: tally,
    askMachineJudge: (query) => askSmallModel(query, runPricedModelCommand),
    meter: (askJudge) => (query) => {
      const startedAtMs = performance.now();
      try {
        return askJudge(query);
      } finally {
        tally.judgeCallCount += 1;
        tally.judgeMs += performance.now() - startedAtMs;
      }
    },
  };
}
