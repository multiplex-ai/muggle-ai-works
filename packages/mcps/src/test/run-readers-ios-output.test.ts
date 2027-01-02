/**
 * Tests what every reader prints for a local iOS run: the app and device, the outcome in plain words, and no dashboard.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

const { tempRoot } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  return { tempRoot: mkdtempSync(join(tmpdir(), "ios-run-readers-test-")) };
});

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => tempRoot }));

import { RunStopReasonEnum } from "../mcp/local/services/execution-stop-types.js";
import { buildIosRunOutcomeUpdates } from "../mcp/local/services/ios-local-run-result.js";
import { IOS_RUN_INCONCLUSIVE_NEXT_STEPS } from "../mcp/local/services/ios-run-wording-constants.js";
import { getRunResultStorageService } from "../mcp/local/services/run-result-storage-service.js";
import { readRunView, renderRunViewHtml, renderRunViewText } from "../mcp/local/services/run-view/index.js";
import {
  IosLocalRunInconclusiveReasonEnum,
  RunSubstrateEnum,
  type IIosLocalRunAppResult,
  type IIosRunResult,
} from "../mcp/local/types/index.js";
import { formatStoredRunReport } from "../mcp/tools/local/run-report.js";
import { getTool } from "../mcp/tools/local/tool-registry.js";
import contract from "./fixtures/ios-local-run-contract.json" with { type: "json" };

const passedResult = contract.runResult as IIosLocalRunAppResult;
const failedResult = {
  ...passedResult,
  status: "failed",
  verdict: "failed",
  headline: "Wrong total",
  summary: "The discount was not applied.",
  evidence: "The total still reads $20.00.",
} as IIosLocalRunAppResult;
const inconclusiveResult = {
  ...passedResult,
  ...contract.inconclusiveRunResultFields,
  headline: "Run failed",
  summary: "The run failed early.",
  evidence: "The wallet has no balance.",
} as IIosLocalRunAppResult;

function storeIosRun(outcome: Parameters<typeof buildIosRunOutcomeUpdates>[0]): IIosRunResult {
  const storage = getRunResultStorageService();
  const created = storage.createIosRunResult({
    title: contract.runJob.title,
    appPath: contract.runJob.appPath,
    localExecutionContext: { runByUserId: "user-1" },
  });
  return storage.updateRunResult(created.id, buildIosRunOutcomeUpdates(outcome)) as IIosRunResult;
}

const withoutVolatile = (text: string, run: IIosRunResult): string =>
  text.replaceAll(run.id, "<run>").replaceAll(tempRoot, "<data>").replace(/<data>[^\s"]*/g, (file) => file.replaceAll("\\", "/"));

async function callTool(name: string, input: Record<string, unknown>): Promise<{ content: string; data?: unknown }> {
  return (await getTool(name)!.execute({ input: input, correlationId: "test" } as never)) as never;
}

beforeEach(() => fs.rmSync(path.join(tempRoot, "run-results"), { recursive: true, force: true }));
beforeEach(() => fs.mkdirSync(path.join(tempRoot, "run-results"), { recursive: true }));

describe("stored iOS run", () => {
  it("round-trips without a test case or a URL", () => {
    const created = getRunResultStorageService().createIosRunResult({
      title: "Sign in",
      appPath: "/Users/dev/shop/build/Shop.app",
      localExecutionContext: { runByUserId: "user-1" },
    });

    expect(getRunResultStorageService().getRunResult(created.id)).toEqual(created);
    expect(created).toMatchObject({ substrate: RunSubstrateEnum.Ios, status: "pending", title: "Sign in" });
    expect(created).not.toHaveProperty("localUrl");
    expect(created).not.toHaveProperty("cloudTestCaseId");
  });
});

describe("iOS run reports", () => {
  it.each([
    ["passed", { studioResult: passedResult }],
    ["failed", { studioResult: failedResult }],
    ["inconclusive on an empty wallet", { studioResult: inconclusiveResult }],
    ["inconclusive with no result", { studioResult: undefined }],
    ["cancelled", { studioResult: undefined, stopReason: RunStopReasonEnum.Cancelled }],
  ])("reports a run that %s", async (_description, outcome) => {
    const run = storeIosRun(outcome);
    const details = (await callTool("muggle-local-run-result-get", { runId: run.id })).content;

    expect(withoutVolatile(formatStoredRunReport(run), run)).toMatchSnapshot();
    expect(withoutVolatile(details, run)).toMatchSnapshot();
    for (const report of [formatStoredRunReport(run), details]) {
      expect(report).toContain("stays on this Mac");
      expect(report).not.toMatch(/dashboard\/|Dashboard:|View URL|undefined/);
    }
  });

  it("never words an inconclusive run as a failure", async () => {
    const run = storeIosRun({ studioResult: inconclusiveResult });
    const result = await callTool("muggle-local-run-result-get", { runId: run.id });

    expect(result.content).not.toMatch(/fail/i);
    expect(result.data).not.toHaveProperty("failedStepIndex");
    expect(result.data).not.toHaveProperty("terminalOutcome");
  });

  it("lists the run as an iOS run", async () => {
    const run = storeIosRun({ studioResult: inconclusiveResult });

    expect((await callTool("muggle-local-run-result-list", {})).content).toContain(`**${run.id}** - iOS - inconclusive`);
  });

  it("gives each inconclusive reason its own single sentence", () => {
    const nextSteps = Object.values(IosLocalRunInconclusiveReasonEnum).map(
      (reason) => IOS_RUN_INCONCLUSIVE_NEXT_STEPS[reason],
    );

    expect(new Set(nextSteps).size).toBe(nextSteps.length);
    for (const nextStep of nextSteps) expect(nextStep).toMatch(/^[A-Z][^.]*\.$/);
  });
});

describe("iOS run view", () => {
  const writeActionScript = (run: IIosRunResult): void => {
    const sessionDir = path.join(tempRoot, "sessions", run.id);
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.writeFileSync(
      path.join(sessionDir, "action-script.json"),
      JSON.stringify({
        actionScriptName: "Sign in",
        steps: [{ briefExplanation: "Open the sign-in form.", operation: { action: "tap" } }],
      }),
    );
  };

  it.each([
    ["passed", { studioResult: passedResult }],
    ["inconclusive", { studioResult: inconclusiveResult }],
  ])("shows the app and device of a run that %s", (_description, outcome) => {
    const run = storeIosRun(outcome);
    writeActionScript(run);
    const runView = readRunView(run.id);

    expect(withoutVolatile(renderRunViewText(runView, { includeHtmlOffer: false }), run)).toMatchSnapshot();
    expect(renderRunViewHtml(runView)).toContain("Shop.app (com.example.shop) on iPhone 17");
  });

  it("puts the inconclusive reason on the page", () => {
    const run = storeIosRun({ studioResult: inconclusiveResult });
    writeActionScript(run);

    expect(renderRunViewHtml(readRunView(run.id))).toContain("the app was not judged (insufficient_balance)");
  });

  it("still explains a run that ended before recording a step", () => {
    const run = storeIosRun({ studioResult: undefined });
    fs.mkdirSync(path.join(tempRoot, "sessions", run.id), { recursive: true });

    const text = renderRunViewText(readRunView(run.id), { includeHtmlOffer: false });

    expect(text).toContain("the app was not judged (harness_fault)");
    expect(text).toContain("no steps recorded");
  });
});
