/**
 * Tests for the run store's cheap reads: ids without parsing records, and only the records written since a time.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, describe, expect, it, vi } from "vitest";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "run-result-recent-"));

vi.mock("../mcp/local/services/storage-service.js", () => ({
  getStorageService: () => ({ getDataDir: () => dataDir }),
}));

const { RunResultStorageService } = await import("../mcp/local/services/run-result-storage-service.js");

const writeRecord = (runId: string, modifiedAtMs: number) => {
  const recordPath = path.join(dataDir, "run-results", `${runId}.json`);
  fs.writeFileSync(recordPath, JSON.stringify({ id: runId, createdAt: new Date(modifiedAtMs).toISOString(), status: "running" }));
  fs.utimesSync(recordPath, new Date(modifiedAtMs), new Date(modifiedAtMs));
};

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("the run store's recent reads", () => {
  it("lists ids and reads only records written since the time, newest first", () => {
    const storage = new RunResultStorageService();
    const nowMs = Date.UTC(2027, 0, 2);
    writeRecord("old-run", nowMs - 48 * 60 * 60 * 1000);
    writeRecord("recent-run", nowMs - 60 * 1000);
    writeRecord("newest-run", nowMs);

    expect(storage.listRunResultIds().sort()).toEqual(["newest-run", "old-run", "recent-run"]);
    expect(storage.listRunResultsModifiedSince(nowMs - 24 * 60 * 60 * 1000).map((runResult) => runResult.id)).toEqual([
      "newest-run",
      "recent-run",
    ]);
  });
});
