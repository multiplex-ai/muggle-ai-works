/**
 * Tests the local iOS run contract and how its result becomes a stored run.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LlmSource } from "../shared/llm-source/llm-source-types.js";
import { IosRunVerdictEnum } from "../mcp/e2e/contracts/ios-pool-types.js";
import { RunStopReasonEnum } from "../mcp/local/services/execution-stop-types.js";
import { buildIosRunOutcomeUpdates, readIosLocalRunResult } from "../mcp/local/services/ios-local-run-result.js";
import { StudioCapabilityEnum } from "../mcp/local/services/studio-run-session-types.js";
import {
  IosLocalRunInconclusiveReasonEnum,
  IosLocalRunJobKindEnum,
  IosLocalRunProofStepEnum,
  IosLocalRunStatusEnum,
  IosLocalRunStepOutcomeEnum,
  LocalRunStatus,
  type IIosLocalRunAppJob,
  type IIosLocalRunAppResult,
} from "../mcp/local/types/index.js";
import contract from "./fixtures/ios-local-run-contract.json" with { type: "json" };

const RUN_ID = contract.runResult.runId;
const runResult = contract.runResult as IIosLocalRunAppResult;

let tempDir: string;
let resultFilePath: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ios-local-run-result-test-"));
  resultFilePath = path.join(tempDir, "result.json");
});

afterEach(() => fs.rmSync(tempDir, { recursive: true, force: true }));

const readWritten = (written: unknown) => {
  fs.writeFileSync(resultFilePath, typeof written === "string" ? written : JSON.stringify(written));
  return readIosLocalRunResult({ resultFilePath: resultFilePath, runId: RUN_ID });
};

describe("contract values", () => {
  it("pins every wire value", () => {
    expect(Object.values(IosLocalRunInconclusiveReasonEnum)).toEqual([
      "insufficient_balance",
      "wallet_unreachable",
      "wallet_request_failed",
      "model_unreachable",
      "model_plan_limit",
      "model_refused",
      "run_timed_out",
      "secret_missing",
      "app_not_launchable",
      "harness_fault",
    ]);
    expect(Object.values(IosLocalRunJobKindEnum)).toEqual(["run", "proof"]);
    expect(Object.values(IosLocalRunProofStepEnum)).toEqual([
      "create_simulator",
      "take_screenshot",
      "tap",
      "delete_simulator",
    ]);
    expect(Object.values(IosLocalRunStatusEnum)).toEqual(["passed", "failed", "cancelled", "inconclusive"]);
    expect(Object.values(IosLocalRunStepOutcomeEnum)).toEqual(["success", "failure", "interrupted"]);
    expect(Object.values(IosRunVerdictEnum)).toEqual(["passed", "failed", "goal_unachievable"]);
    expect(Object.values(LlmSource)).toEqual(["muggle-credit", "anthropic-api-key", "local-model", "claude-code"]);
  });

  it("names the capability a Studio that runs iOS apps lists", () => {
    expect(StudioCapabilityEnum.IosRun).toBe("ios-run");
  });

  it("names the sample job's fields", () => {
    const { kind, ...sampleJob } = contract.runJob;
    const job: IIosLocalRunAppJob = { kind: IosLocalRunJobKindEnum.Run, ...sampleJob };

    expect(job).toEqual({ ...contract.runJob, kind: kind });
  });
});

describe("readIosLocalRunResult", () => {
  it("round-trips the sample results", () => {
    const inconclusive = { ...contract.runResult, ...contract.inconclusiveRunResultFields };

    expect(readWritten(contract.runResult)).toEqual(contract.runResult);
    expect(readWritten(inconclusive)).toEqual(inconclusive);
    expect(readWritten(contract.proofResult)).toEqual(contract.proofResult);
  });

  it("returns nothing for a missing file", () => {
    expect(readIosLocalRunResult({ resultFilePath: resultFilePath, runId: RUN_ID })).toBeUndefined();
  });

  it.each([
    ["truncated JSON", '{"kind":"run"'],
    ["another run's result", { ...contract.runResult, runId: "other" }],
    ["an unknown status", { ...contract.runResult, status: "flaky" }],
    ["a pass with no verdict", { ...contract.runResult, verdict: null }],
    ["a pass whose verdict is a failure", { ...contract.runResult, verdict: "failed" }],
    ["a failure whose verdict is a pass", { ...contract.runResult, status: "failed" }],
    ["an inconclusive run with no reason", { ...contract.runResult, status: "inconclusive", verdict: null }],
    ["a pass with an inconclusive reason", { ...contract.runResult, inconclusiveReason: "harness_fault" }],
    ["a failed proof", { ...contract.proofResult, status: "failed", inconclusiveReason: undefined }],
  ])("returns nothing for %s", (_description, written) => {
    expect(readWritten(written)).toBeUndefined();
  });
});

describe("buildIosRunOutcomeUpdates", () => {
  it.each([
    [IosLocalRunStatusEnum.Passed, LocalRunStatus.PASSED],
    [IosLocalRunStatusEnum.Failed, LocalRunStatus.FAILED],
    [IosLocalRunStatusEnum.Cancelled, LocalRunStatus.CANCELLED],
    [IosLocalRunStatusEnum.Inconclusive, LocalRunStatus.INCONCLUSIVE],
  ])("stores a %s result as %s", (studioStatus, storedStatus) => {
    const updates = buildIosRunOutcomeUpdates({ studioResult: { ...runResult, status: studioStatus } });

    expect(updates.status).toBe(storedStatus);
    expect(updates.executionTimeMs).toBe(9000);
  });

  it("keeps the reason of an inconclusive result", () => {
    const studioResult = { ...runResult, ...contract.inconclusiveRunResultFields } as IIosLocalRunAppResult;

    expect(buildIosRunOutcomeUpdates({ studioResult: studioResult })).toMatchObject({
      status: "inconclusive",
      inconclusiveReason: "insufficient_balance",
      studioReturnedResult: studioResult,
    });
  });

  it("reads a missing result as a harness fault, never a failure", () => {
    expect(buildIosRunOutcomeUpdates({ studioResult: undefined })).toEqual({
      status: "inconclusive",
      inconclusiveReason: "harness_fault",
    });
  });

  it("keeps why Works stopped a run that left no result", () => {
    expect(buildIosRunOutcomeUpdates({ studioResult: undefined, stopReason: RunStopReasonEnum.Cancelled })).toEqual({
      status: "cancelled",
      stopReason: RunStopReasonEnum.Cancelled,
    });
    expect(buildIosRunOutcomeUpdates({ studioResult: undefined, stopReason: RunStopReasonEnum.Timeout })).toEqual({
      status: "inconclusive",
      inconclusiveReason: "run_timed_out",
      stopReason: RunStopReasonEnum.Timeout,
    });
  });
});
