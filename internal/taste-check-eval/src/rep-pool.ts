/** Runs reps side by side, each in its own process, since a judge call blocks the process that makes it. */

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { TASTE_EVAL_REP_TIMEOUT_MS } from "./constants.js";
import { TasteEvalFailureKind, type ITasteEvalRepRequest, type ITasteEvalRepResult } from "./types.js";

const WORKS_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const REP_WORKER_PATH = fileURLToPath(new URL("./rep-worker.ts", import.meta.url));

function failedRep(request: ITasteEvalRepRequest, detail: string, startedAtMs: number): ITasteEvalRepResult {
  return {
    scenarioName: request.scenarioName,
    repIndex: request.repIndex,
    isPassed: false,
    failures: [{ kind: TasteEvalFailureKind.Unchecked, detail: detail }],
    durationMs: Date.now() - startedAtMs,
  };
}

function runRepInWorker(request: ITasteEvalRepRequest): Promise<ITasteEvalRepResult> {
  const startedAtMs = Date.now();
  return new Promise((resolveRep) => {
    const worker = spawn(
      process.execPath,
      ["--import", "tsx", REP_WORKER_PATH, "--suite-file", request.suiteFilePath, "--scenario", request.scenarioName, "--rep", String(request.repIndex)],
      { cwd: WORKS_ROOT, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    let stdoutText = "";
    let stderrText = "";
    worker.stdout.on("data", (chunk: Buffer) => (stdoutText += chunk.toString("utf-8")));
    worker.stderr.on("data", (chunk: Buffer) => (stderrText += chunk.toString("utf-8")));
    const timer = setTimeout(() => worker.kill(), TASTE_EVAL_REP_TIMEOUT_MS);
    worker.on("error", (error) => {
      clearTimeout(timer);
      resolveRep(failedRep(request, `the rep's process did not start: ${error.message}`, startedAtMs));
    });
    worker.on("close", (exitCode) => {
      clearTimeout(timer);
      const resultLine = stdoutText.trim().split("\n").pop() ?? "";
      try {
        resolveRep(JSON.parse(resultLine) as ITasteEvalRepResult);
      } catch {
        const stderrTail = stderrText.trim().split("\n").slice(-3).join(" / ");
        resolveRep(failedRep(request, `the rep's process exited ${exitCode ?? "on timeout"} with no result${stderrTail ? `: ${stderrTail}` : ""}`, startedAtMs));
      }
    });
  });
}

/**
 * Run every rep, at most `concurrency` at once.
 * @param requests - The reps.
 * @param concurrency - Reps running at once.
 * @returns Their results, in the order asked.
 */
export async function runTasteEvalReps(requests: readonly ITasteEvalRepRequest[], concurrency: number): Promise<ITasteEvalRepResult[]> {
  const results: ITasteEvalRepResult[] = new Array<ITasteEvalRepResult>(requests.length);
  let nextIndex = 0;
  const runLane = async (): Promise<void> => {
    while (nextIndex < requests.length) {
      const requestIndex = nextIndex;
      nextIndex += 1;
      results[requestIndex] = await runRepInWorker(requests[requestIndex]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, requests.length) }, () => runLane()));
  return results;
}
