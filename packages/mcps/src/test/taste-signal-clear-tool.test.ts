/** The signal clear tool deletes what Muggle Watch captured and reports how many it removed. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { appendTasteSignal, listTasteSignals } from "../shared/taste-profile/taste-signal-journal.js";
import { TasteSignalKind } from "../shared/taste-profile/types.js";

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

beforeEach(() => {
  dataDirectory.path = fs.mkdtempSync(path.join(os.tmpdir(), "taste-clear-tool-"));
});

afterEach(() => {
  fs.rmSync(dataDirectory.path, { recursive: true, force: true });
});

describe("muggle-local-taste-signal-clear", () => {
  it("removes the chat signals only and returns the removed count", async () => {
    appendTasteSignal({ kind: TasteSignalKind.ChatChoice, text: "no drafts" });
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "kept" });
    const clearTool = allLocalQaTools.find((tool) => tool.name === "muggle-local-taste-signal-clear");

    const toolResult = await clearTool!.execute({ input: { kind: "ChatChoice" }, correlationId: "test" });

    expect(toolResult.isError).toBe(false);
    expect(JSON.parse(toolResult.content)).toEqual({ removedCount: 1 });
    expect(listTasteSignals().map((signal) => signal.text)).toEqual(["kept"]);
  });

  it("removes collected review comments and keeps the ones a cycle recorded", async () => {
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "cycle" });
    appendTasteSignal({ kind: TasteSignalKind.ReviewComment, text: "collected", isCollected: true });
    const clearTool = allLocalQaTools.find((tool) => tool.name === "muggle-local-taste-signal-clear");

    const toolResult = await clearTool!.execute({ input: { kind: "ReviewComment" }, correlationId: "test" });

    expect(JSON.parse(toolResult.content)).toEqual({ removedCount: 1 });
    expect(listTasteSignals().map((signal) => signal.text)).toEqual(["cycle"]);
  });
});
