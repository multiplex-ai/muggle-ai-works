/**
 * Tests that a stored local run yields the failed step and terminal outcome its cloud upload reports.
 */

import { describe, expect, it } from "vitest";

import { RunStopReasonEnum } from "../mcp/local/services/execution-stop-types.js";
import { resolveLocalRunFailureFacts } from "../mcp/tools/local/run-failure-facts.js";
import { LocalRunTerminalOutcome } from "../mcp/local/types/enums.js";
import type { IRunResult } from "../mcp/local/types/run-result-storage-types.js";

const RECORDED_STEPS = [
  { operation: { action: "navigate" } },
  { operation: { action: "click" } },
  { operation: { action: "halt" } },
];

function buildRunResult(overrides: Partial<IRunResult>): IRunResult {
  return {
    id: "run-1",
    runType: "generation",
    status: "failed",
    cloudTestCaseId: "tc-1",
    projectId: "project-1",
    useCaseId: "uc-1",
    localUrl: "http://localhost:3000",
    productionUrl: "https://example.com",
    localExecutionContext: {
      originalUrl: "http://localhost:3000",
      productionUrl: "https://example.com",
      runByUserId: "auth0|test",
    },
    createdAt: "2026-12-23T00:00:00.000Z",
    updatedAt: "2026-12-23T00:00:00.000Z",
    ...overrides,
  };
}

describe("resolveLocalRunFailureFacts", () => {
  it("names the last recorded step of a failed generation, the step it stopped on", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ studioReturnedResult: { status: "bug_detected", steps: RECORDED_STEPS } }),
    );

    expect(facts).toEqual({ failedStepIndex: 2 });
  });

  it("names no step for a replay, whose stored script is the whole input script", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ runType: "replay", studioReturnedResult: { status: "failure", steps: RECORDED_STEPS } }),
    );

    expect(facts.failedStepIndex).toBeUndefined();
  });

  it("names no step for a generation that recorded none", () => {
    expect(resolveLocalRunFailureFacts(buildRunResult({ studioReturnedResult: { steps: [] } }))).toEqual({});
  });

  it("reports nothing for a run that passed", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ status: "passed", studioReturnedResult: { status: "success", steps: RECORDED_STEPS } }),
    );

    expect(facts).toEqual({});
  });

  it("reads an empty wallet from Studio's verdict", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ runType: "replay", studioReturnedResult: { status: "insufficient_balance" } }),
    );

    expect(facts.terminalOutcome).toBe(LocalRunTerminalOutcome.InsufficientBalance);
  });

  it("reads a time-limit stop from the kept stop reason", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ stopReason: RunStopReasonEnum.Timeout, studioReturnedResult: { steps: RECORDED_STEPS } }),
    );

    expect(facts).toEqual({ failedStepIndex: 2, terminalOutcome: LocalRunTerminalOutcome.Timeout });
  });

  it("reads a time-limit stop from the message of a run stored before the stop reason was kept", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ errorMessage: "Run stopped: it exceeded its 300000ms time limit.\nStudio logs: /tmp/run-1" }),
    );

    expect(facts.terminalOutcome).toBe(LocalRunTerminalOutcome.Timeout);
  });

  it("reads a timeout Studio itself reported", () => {
    const facts = resolveLocalRunFailureFacts(buildRunResult({ studioReturnedResult: { status: "timeout" } }));

    expect(facts.terminalOutcome).toBe(LocalRunTerminalOutcome.Timeout);
  });

  it("puts a cancel before the wallet and the time limit", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({
        status: "cancelled",
        stopReason: RunStopReasonEnum.Timeout,
        studioReturnedResult: { status: "insufficient_balance" },
      }),
    );

    expect(facts.terminalOutcome).toBe(LocalRunTerminalOutcome.Cancelled);
  });

  it("puts an empty wallet before the time limit it ran into", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ stopReason: RunStopReasonEnum.Timeout, studioReturnedResult: { status: "insufficient_balance" } }),
    );

    expect(facts.terminalOutcome).toBe(LocalRunTerminalOutcome.InsufficientBalance);
  });

  it("reports no outcome for a run that failed on its verdict alone", () => {
    const facts = resolveLocalRunFailureFacts(
      buildRunResult({ errorMessage: "Studio finished the run without passing it.", studioReturnedResult: { status: "goal_not_achievable" } }),
    );

    expect(facts.terminalOutcome).toBeUndefined();
  });
});
