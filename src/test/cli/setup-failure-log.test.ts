/**
 * Tests for what a failed Studio download leaves behind.
 *
 * It used to print the error and exit, with no next step and no log to send support.
 */

import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { formatSetupFailureNextStep, writeSetupFailureLog } from "../../cli/setup-failure-log.js";

let dataDir = "";

beforeEach(() => {
  dataDir = mkdtempSync(path.join(tmpdir(), "muggle-setup-failure-"));
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("a failed Studio download", () => {
  it("writes the failure, version and URL to a log in the data directory", () => {
    const logPath = writeSetupFailureLog({
      dataDir: dataDir,
      failure: new Error("Checksum verification failed!"),
      version: "1.2.3",
      downloadUrl: "https://example.invalid/electron-app-v1.2.3/MuggleAI.zip",
    });

    const logText = readFileSync(logPath, "utf-8");
    expect(logPath).toBe(path.join(dataDir, "setup-failure.log"));
    expect(logText).toContain("Checksum verification failed!");
    expect(logText).toContain("Studio version: 1.2.3");
    expect(logText).toContain("Download URL: https://example.invalid/electron-app-v1.2.3/MuggleAI.zip");
  });

  it("names the retry, then the report with the log path", () => {
    const nextStep = formatSetupFailureNextStep("/home/me/.muggle-ai/setup-failure.log");

    expect(nextStep).toContain("run `muggle setup` again");
    expect(nextStep).toContain("muggle-remote-bug-report-create");
    expect(nextStep.endsWith("attach /home/me/.muggle-ai/setup-failure.log.")).toBe(true);
  });

  it("falls back to the printed output when no log could be written", () => {
    expect(formatSetupFailureNextStep(undefined).endsWith("attach the output above.")).toBe(true);
  });
});
