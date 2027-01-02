/**
 * Pins the text every reader prints for a web run, so a second kind of run can never change it.
 */

import * as fs from "node:fs";
import * as path from "node:path";

import { beforeAll, describe, expect, it, vi } from "vitest";

const { tempRoot } = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  return { tempRoot: mkdtempSync(join(tmpdir(), "web-run-readers-test-")) };
});

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => tempRoot }));

import { getRunResultStorageService } from "../mcp/local/services/run-result-storage-service.js";
import { readRunView, renderRunViewHtml, renderRunViewText } from "../mcp/local/services/run-view/index.js";
import type { IRunResult } from "../mcp/local/types/index.js";
import { formatRunOutcomeLines } from "../mcp/tools/local/run-outcome-lines.js";
import { formatStoredRunReport } from "../mcp/tools/local/run-report.js";
import { getTool } from "../mcp/tools/local/tool-registry.js";

const FAILED_RUN_ID = "11111111-1111-4111-8111-111111111111";
const PASSED_RUN_ID = "22222222-2222-4222-8222-222222222222";

/** A record as stored before runs named their substrate. */
function buildStoredWebRun(overrides: Record<string, unknown>): IRunResult {
  return {
    id: FAILED_RUN_ID,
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
      runByUserId: "user-1",
    },
    executionTimeMs: 1200,
    errorMessage: "The total was wrong.",
    studioReturnedResult: { status: "bug_detected", steps: [{}, {}] },
    createdAt: "2026-12-23T00:00:00.000Z",
    updatedAt: "2026-12-23T00:00:00.000Z",
    ...overrides,
  } as IRunResult;
}

// The data folder is per run and the dashboard host depends on the lane the environment names.
const withoutTempRoot = (text: string): string =>
  text.replaceAll(tempRoot, "<data>").replace(/<data>[^\s"<]*/g, (file) => file.replaceAll("\\", "/")).replace(/https?:\/\/[^\s"]+(?=\/muggleTestV0)/g, "<dashboard>");

async function callTool(name: string, input: Record<string, unknown>): Promise<unknown> {
  const toolResult = await getTool(name)!.execute({ input: input, correlationId: "test" } as never);
  return JSON.parse(JSON.stringify(toolResult), (_key, value: unknown) => (typeof value === "string" ? withoutTempRoot(value) : value));
}

beforeAll(() => {
  const storage = getRunResultStorageService();
  storage.saveRunResult(buildStoredWebRun({}));
  storage.saveRunResult(
    buildStoredWebRun({
      id: PASSED_RUN_ID,
      status: "passed",
      errorMessage: undefined,
      viewUrl: "https://example.com/run/1",
      studioReturnedResult: { status: "success", steps: [{}] },
      createdAt: "2026-12-22T00:00:00.000Z",
    }),
  );
  const sessionDir = path.join(tempRoot, "sessions", FAILED_RUN_ID);
  fs.mkdirSync(sessionDir, { recursive: true });
  fs.writeFileSync(
    path.join(sessionDir, "action-script.json"),
    JSON.stringify({
      actionScriptName: "Check out",
      steps: [{ briefExplanation: "Open the cart.", operation: { action: "navigate", url: "http://localhost:3000/cart" } }],
      summaryStep: { briefExplanation: "The total was wrong." },
    }),
  );
});

describe("web run output", () => {
  it("loads a stored record unchanged", () => {
    expect(getRunResultStorageService().getRunResult(FAILED_RUN_ID)).toEqual(buildStoredWebRun({}));
  });

  it("creates a record with no new field", () => {
    const created = getRunResultStorageService().createRunResult({
      runType: "replay",
      cloudTestCaseId: "tc-2",
      projectId: "project-1",
      useCaseId: "uc-1",
      localUrl: "http://localhost:3000",
      productionUrl: "https://example.com",
      localExecutionContext: {
        originalUrl: "http://localhost:3000",
        productionUrl: "https://example.com",
        runByUserId: "user-1",
      },
    });
    fs.unlinkSync(path.join(tempRoot, "run-results", `${created.id}.json`));

    expect(Object.keys(created)).toMatchSnapshot();
  });

  it("prints the same reports", () => {
    for (const runId of [FAILED_RUN_ID, PASSED_RUN_ID]) {
      const storedRun = getRunResultStorageService().getRunResult(runId)!;
      expect(formatStoredRunReport(storedRun)).toMatchSnapshot();
      expect(formatRunOutcomeLines(storedRun)).toMatchSnapshot();
    }
  });

  it("renders the same run view", () => {
    const runView = readRunView(FAILED_RUN_ID);

    expect(withoutTempRoot(renderRunViewText(runView, { includeHtmlOffer: true }))).toMatchSnapshot();
    expect(withoutTempRoot(renderRunViewHtml(runView))).toMatchSnapshot();
  });

  it("returns the same tool results", async () => {
    expect(await callTool("muggle-local-run-result-get", { runId: FAILED_RUN_ID })).toMatchSnapshot();
    expect(await callTool("muggle-local-run-result-get", { runId: PASSED_RUN_ID })).toMatchSnapshot();
    expect(await callTool("muggle-local-run-result-list", {})).toMatchSnapshot();
    expect(await callTool("muggle-local-run-steps-get", { runId: FAILED_RUN_ID })).toMatchSnapshot();
  });
});
