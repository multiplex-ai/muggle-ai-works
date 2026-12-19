/**
 * Tests for the message a failed or stopped Studio run stores.
 *
 * It used to be "Electron exited with code N." followed by Studio's whole stdout and stderr.
 */

import { describe, expect, it } from "vitest";

import { RunStopReasonEnum } from "../mcp/local/services/execution-stop-types.js";
import { describeRunnerExit } from "../mcp/local/services/runner-exit-message.js";

const LOGS_DIR = "/home/me/.muggle-ai/sessions/run-1";

describe("describeRunnerExit", () => {
  it("classifies an unexplained exit, points at the logs and gives the retry-then-report step", () => {
    const message = describeRunnerExit({ exitCode: 1, timeoutMs: 1000, logsDir: LOGS_DIR });

    expect(message.split("\n")).toEqual([
      "Studio stopped unexpectedly (exit code 1).",
      `Studio logs: ${LOGS_DIR} (stdout.log, stderr.log)`,
      "Run again. If it stops the same way, report it with `muggle-remote-bug-report-create` and attach the logs above.",
    ]);
    expect(message).not.toContain("STDOUT");
  });

  it("reads exit code 26 as a finished run without a pass, sending the reader to the verdict", () => {
    const message = describeRunnerExit({ exitCode: 26, timeoutMs: 1000, logsDir: LOGS_DIR });

    expect(message.split("\n")[0]).toBe("Studio finished the run without passing it: the Studio Verdict line says why.");
    expect(message).not.toContain("report it");
  });

  it("keeps the early clean exit and the stopped-run headlines", () => {
    expect(describeRunnerExit({ exitCode: 0, timeoutMs: 1000, logsDir: LOGS_DIR }).split("\n")[0]).toBe(
      "Studio exited (code 0) before writing a generated script — was the window closed?",
    );
    expect(
      describeRunnerExit({ exitCode: 0, stopReason: RunStopReasonEnum.Timeout, timeoutMs: 1000, logsDir: LOGS_DIR }).split("\n")[0],
    ).toBe("Run stopped: it exceeded its 1000ms time limit.");
  });
});
