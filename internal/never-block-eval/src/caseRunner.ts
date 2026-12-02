import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import {
  ARM_SCRIPT_NAME,
  CASE_BASE_BRANCH,
  CASE_PR_NUMBER,
  CASE_REPO,
  LAST_SEEN_FILE,
  LOOP_SCRIPT_NAME,
  NO_WAKE,
  PRS_FILE,
  SCRIPT_TIMEOUT_MS,
  SINGLE_POLL_LOOP_ENV,
  WAKE_LINE_PREFIXES,
  WATCH_DUE_FILE,
  WATCH_FETCH_LOG_FILE,
  WATCH_QOS_LEDGER_OFF_ENV,
  WATERMARK_FILE,
} from "./constants.js";
import { selectStubPoll, toBashPath, writeStubGh } from "./stubGh.js";
import type { CaseObservation, CaseVerdict, DeterministicCase } from "./types.js";

const EVAL_OWNER_SESSION = "never-block-eval";
// Shown with a failed expectation, so a reader sees what the script did print.
const OUTPUT_EXCERPT_MAX_CHARS = 600;

function seedSlot(slotDir: string, deterministicCase: DeterministicCase): void {
  const prUrl = `https://github.com/${CASE_REPO}/pull/${CASE_PR_NUMBER}`;
  const prEntry = {
    url: prUrl,
    repo: CASE_REPO,
    provider: "github",
    number: CASE_PR_NUMBER,
    state: "open",
    head_sha: deterministicCase.poll.stateLine.head,
  };
  writeFileSync(join(slotDir, PRS_FILE), `${JSON.stringify([prEntry], null, 2)}\n`);
  const lastSeen = { [`${CASE_REPO}#${CASE_PR_NUMBER}`]: deterministicCase.lastSeen };
  writeFileSync(join(slotDir, LAST_SEEN_FILE), `${JSON.stringify(lastSeen, null, 2)}\n`);
}

/** The watermark the arm seeded with the case's keys laid over it; the arm's other keys stay as seeded. */
export function overlayWatermark(seededWatermark: string, caseWatermark: Record<string, string>): string {
  const overriddenKeys = new Set(Object.keys(caseWatermark));
  const keptLines = seededWatermark
    .split(/\r?\n/)
    .filter((line) => line.length > 0 && !overriddenKeys.has(line.slice(0, line.indexOf("="))));
  const caseLines = Object.entries(caseWatermark).map(([key, value]) => `${key}="${value}"`);
  return `${[...keptLines, ...caseLines].join("\n")}\n`;
}

function scriptEnv(stubDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...WATCH_QOS_LEDGER_OFF_ENV,
    ...SINGLE_POLL_LOOP_ENV,
    PATH: `${stubDir}${delimiter}${process.env.PATH ?? ""}`,
  };
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.MUGGLE_PR_WATCH_LISTENER;
  return env;
}

function runScript(scriptPath: string, args: string[], env: NodeJS.ProcessEnv): { output: string; isTimedOut: boolean } {
  const spawned = spawnSync("bash", [toBashPath(scriptPath), ...args], { env: env, encoding: "utf8", timeout: SCRIPT_TIMEOUT_MS });
  const isTimedOut = (spawned.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
  if (spawned.error && !isTimedOut) throw spawned.error;
  return { output: spawned.stdout ?? "", isTimedOut: isTimedOut };
}

function readSlotFile(slotDir: string, fileName: string): string {
  const filePath = join(slotDir, fileName);
  return existsSync(filePath) ? readFileSync(filePath, "utf8") : "";
}

/**
 * Replay one case through the shipped watch scripts: arm a fresh slot seeded
 * with the case's `last_seen.json` and PR on the first poll, lay the case's
 * watermark keys over the ones the arm seeded, then run the loop once per poll,
 * prior polls first. Both scripts read GitHub through a stub serving the polls.
 *
 * @param scriptsDir - The directory holding the shipped `pr-watch-*.sh` scripts.
 */
export function runDeterministicCase(deterministicCase: DeterministicCase, scriptsDir: string): CaseObservation {
  const slotDir = mkdtempSync(join(tmpdir(), "never-block-slot-"));
  const polls = [...deterministicCase.priorPolls, deterministicCase.poll];
  const stubDir = writeStubGh(polls, slotDir);
  const observationOf = (drainOutput: string, loopOutputs: string[], timedOutScript?: string): CaseObservation => ({
    drainOutput: drainOutput,
    loopOutput: loopOutputs.join(""),
    dueRecord: readSlotFile(slotDir, WATCH_DUE_FILE),
    fetchLog: readSlotFile(slotDir, WATCH_FETCH_LOG_FILE),
    ...(timedOutScript === undefined ? {} : { timedOutScript: timedOutScript }),
  });
  try {
    seedSlot(slotDir, deterministicCase);
    const env = scriptEnv(stubDir);
    const slotArgs = ["--slot", toBashPath(slotDir), "--repo", CASE_REPO, "--pr", String(CASE_PR_NUMBER), "--base", CASE_BASE_BRANCH];
    const arm = runScript(join(scriptsDir, ARM_SCRIPT_NAME), [...slotArgs, "--owner", EVAL_OWNER_SESSION, "--no-exec"], env);
    if (arm.isTimedOut) return observationOf(arm.output, [], ARM_SCRIPT_NAME);
    writeFileSync(join(slotDir, WATERMARK_FILE), overlayWatermark(readSlotFile(slotDir, WATERMARK_FILE), deterministicCase.watermark));
    const loopOutputs: string[] = [];
    for (let pollIndex = 0; pollIndex < polls.length; pollIndex++) {
      selectStubPoll(stubDir, pollIndex);
      const loop = runScript(join(scriptsDir, LOOP_SCRIPT_NAME), slotArgs, env);
      loopOutputs.push(loop.output);
      if (loop.isTimedOut) return observationOf(arm.output, loopOutputs, LOOP_SCRIPT_NAME);
    }
    return observationOf(arm.output, loopOutputs);
  } finally {
    rmSync(slotDir, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  }
}

function excerptOf(output: string): string {
  const trimmed = output.trim();
  if (trimmed.length === 0) return "(nothing)";
  return trimmed.length > OUTPUT_EXCERPT_MAX_CHARS ? `${trimmed.slice(0, OUTPUT_EXCERPT_MAX_CHARS)}…` : trimmed;
}

function missingSubstrings(expected: string[], actual: string, sourceName: string): string[] {
  return expected
    .filter((substring) => !actual.includes(substring))
    .map((substring) => `${sourceName} lacks "${substring}"; it was: ${excerptOf(actual)}`);
}

function forbiddenSubstrings(forbidden: string[], actual: string, sourceName: string): string[] {
  return forbidden
    .filter((substring) => actual.includes(substring))
    .map((substring) => `${sourceName} holds "${substring}"; it was: ${excerptOf(actual)}`);
}

/** Judge what the scripts did against every expectation of the case. */
export function judgeCase(deterministicCase: DeterministicCase, observation: CaseObservation): CaseVerdict {
  const failures: string[] = [];
  if (observation.timedOutScript !== undefined) failures.push(`${observation.timedOutScript} did not finish within ${SCRIPT_TIMEOUT_MS}ms`);
  const wakeLines = observation.loopOutput.split(/\r?\n/).filter((line) => WAKE_LINE_PREFIXES.some((prefix) => line.startsWith(prefix)));
  const { expect: expectation } = deterministicCase;
  if (expectation.wake === NO_WAKE) {
    failures.push(...wakeLines.map((wakeLine) => `expected no wake, the loop printed: ${wakeLine}`));
  } else if (!wakeLines.some((wakeLine) => wakeLine.includes(expectation.wake))) {
    failures.push(`expected a wake line with "${expectation.wake}"; the loop printed: ${excerptOf(observation.loopOutput)}`);
  }
  failures.push(
    ...missingSubstrings(expectation.eventIncludes, observation.loopOutput, "loop output"),
    ...missingSubstrings(expectation.drainIncludes, observation.drainOutput, "arm drain"),
    ...missingSubstrings(expectation.dueIncludes, observation.dueRecord, WATCH_DUE_FILE),
    ...missingSubstrings(expectation.fetchLogIncludes, observation.fetchLog, WATCH_FETCH_LOG_FILE),
    ...forbiddenSubstrings(expectation.eventExcludes, observation.loopOutput, "loop output"),
    ...forbiddenSubstrings(expectation.dueExcludes, observation.dueRecord, WATCH_DUE_FILE),
  );
  return { caseId: deterministicCase.id, pattern: deterministicCase.pattern, isPassed: failures.length === 0, failures: failures };
}
