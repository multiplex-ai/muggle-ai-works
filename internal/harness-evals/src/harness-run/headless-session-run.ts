import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { IHarnessHeadlessSession } from "../drivers/types.js";
import { SESSION_POLL_INTERVAL_MS, TOOL_CALL_TRACE_DIRECTORY_PREFIX, TOOL_CALL_TRACE_FILE_NAME } from "./constants.js";
import { buildSessionEvents, hasReachedStopPoint, isStopRuleActive } from "./session-events.js";
import { HarnessSessionOutcome } from "./types.js";
import type { HarnessSessionEvent, IHeadlessRunArguments, ISessionProcessEnd } from "./types.js";

/** End a session and everything it started: an npm wrapper, the harness, its hooks and servers. */
function stopProcessTree (sessionProcess: ChildProcess): void {
  if (sessionProcess.pid === undefined || sessionProcess.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/T", "/F", "/PID", String(sessionProcess.pid)], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-sessionProcess.pid, "SIGKILL");
  } catch {
    sessionProcess.kill("SIGKILL");
  }
}

function readToolCallTrace (toolCallTracePath: string): string {
  try {
    return readFileSync(toolCallTracePath, "utf8");
  } catch {
    return "";
  }
}

function superviseSessionProcess (
  headlessSession: IHarnessHeadlessSession,
  runArguments: IHeadlessRunArguments,
  sessionEnvironment: NodeJS.ProcessEnv,
  toolCallTracePath: string,
): Promise<ISessionProcessEnd> {
  const commandLine = headlessSession.buildCommandLine(runArguments.request, sessionEnvironment);
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let decidedOutcome: HarnessSessionOutcome | undefined;
    // Its own process group on POSIX, so stopping the session reaches every process it started.
    const sessionProcess = spawn(commandLine.executable, commandLine.args, {
      cwd: runArguments.workingDirectory,
      env: sessionEnvironment,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    sessionProcess.stdout?.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    sessionProcess.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));

    const endSession = (outcome: HarnessSessionOutcome): void => {
      if (decidedOutcome !== undefined) return;
      decidedOutcome = outcome;
      stopProcessTree(sessionProcess);
    };
    const stopPointPoller = isStopRuleActive(runArguments.stopRule)
      ? setInterval(() => {
        const liveReading = headlessSession.readSession({ stdout: stdout, toolCallTrace: readToolCallTrace(toolCallTracePath) });
        if (hasReachedStopPoint(liveReading, headlessSession, runArguments.stopRule)) endSession(HarnessSessionOutcome.Stopped);
      }, SESSION_POLL_INTERVAL_MS)
      : undefined;
    const deadline = setTimeout(() => endSession(HarnessSessionOutcome.TimedOut), runArguments.timeoutMs);
    const stopWatching = (): void => {
      clearInterval(stopPointPoller);
      clearTimeout(deadline);
    };

    sessionProcess.on("error", (launchError) => {
      stopWatching();
      resolve({
        outcome: HarnessSessionOutcome.FailedToStart,
        exitCode: null,
        stdout: stdout,
        stderr: stderr,
        toolCallTrace: readToolCallTrace(toolCallTracePath),
        launchErrorText: launchError.message,
      });
    });
    sessionProcess.on("close", (exitCode) => {
      stopWatching();
      resolve({
        outcome: decidedOutcome ?? HarnessSessionOutcome.Completed,
        exitCode: decidedOutcome === undefined ? exitCode : null,
        stdout: stdout,
        stderr: stderr,
        toolCallTrace: readToolCallTrace(toolCallTracePath),
      });
    });
  });
}

/**
 * Run one headless session through a harness's driver and read it into `harness-run`'s events. The session gets the
 * caller's environment, plus a fresh tool-call trace file when the harness reports calls through a hook.
 */
export async function runHeadlessSession (
  headlessSession: IHarnessHeadlessSession,
  runArguments: IHeadlessRunArguments,
  baseEnvironment: NodeJS.ProcessEnv,
): Promise<HarnessSessionEvent[]> {
  const traceDirectory = mkdtempSync(path.join(tmpdir(), TOOL_CALL_TRACE_DIRECTORY_PREFIX));
  const toolCallTracePath = path.join(traceDirectory, TOOL_CALL_TRACE_FILE_NAME);
  writeFileSync(toolCallTracePath, "");
  const sessionEnvironment = headlessSession.toolCallTraceEnvVar
    ? { ...baseEnvironment, [headlessSession.toolCallTraceEnvVar]: toolCallTracePath }
    : baseEnvironment;
  try {
    const processEnd = await superviseSessionProcess(headlessSession, runArguments, sessionEnvironment, toolCallTracePath);
    const sessionReading = headlessSession.readSession({ stdout: processEnd.stdout, toolCallTrace: processEnd.toolCallTrace });
    return buildSessionEvents(sessionReading, headlessSession, processEnd);
  } finally {
    try {
      rmSync(traceDirectory, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // A killed session can hold the trace open for a moment on Windows; the file is scratch, so a failed cleanup is not a failed run.
    }
  }
}
