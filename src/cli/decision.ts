import { defaultGhRunner } from "../pr-walkthrough/gh.js";
import { createLinearRunner } from "../pr-decision/linearRunner.js";
import { resolvePreferenceValue } from "../pr-watch/watchPreferences.js";
import { parseDurationSeconds, resolveSlotPath } from "../pr-decision/decisionFlags.js";
import {
  DecisionRequestError,
  formatDecisionFallbackReportLine,
  formatDecisionPostedLine,
  formatDecisionReadLine,
  postDecision,
  readDecisions,
} from "../pr-decision/decisionService.js";
import { DecisionChannel, type DecisionDeps } from "../pr-decision/types.js";
import type { DecisionPostFlags, DecisionReadFlags } from "./decision-types.js";

function warnWith(message: string): void {
  process.stderr.write(`muggle decision: ${message}\n`);
}

function failWith(message: string): void {
  warnWith(message);
  process.exitCode = 1;
}

function defaultDecisionDeps(): DecisionDeps {
  return {
    runGh: defaultGhRunner,
    nowEpochSeconds: () => Math.floor(Date.now() / 1000),
    readPreference: (preferenceKey) => resolvePreferenceValue(preferenceKey),
    environment: process.env,
    runLinear: createLinearRunner(process.env),
  };
}

function parsePrNumber(prFlag: string): number {
  const prNumber = Number(prFlag);
  if (!Number.isInteger(prNumber) || prNumber <= 0) throw new DecisionRequestError("--pr must be a PR number");
  return prNumber;
}

function parseDefaultOption(defaultFlag: string | undefined): number | null {
  if (defaultFlag === undefined) return null;
  const defaultOption = Number(defaultFlag);
  if (!Number.isInteger(defaultOption)) throw new DecisionRequestError("--default must be an option number");
  return defaultOption;
}

function parseDefaultAfter(defaultAfterFlag: string | undefined): number | null {
  if (defaultAfterFlag === undefined) return null;
  const seconds = parseDurationSeconds(defaultAfterFlag);
  if (seconds === null) throw new DecisionRequestError("--default-after must be a duration such as 24h, 90m or 2d");
  return seconds;
}

function parseThreadCommentIds(threadFlags: string[] | undefined): number[] {
  return (threadFlags ?? []).map((threadFlag) => {
    const commentId = Number(threadFlag);
    if (!Number.isInteger(commentId) || commentId <= 0) throw new DecisionRequestError("--thread must be a review comment id");
    return commentId;
  });
}

function parseChannel(channelFlag: string | undefined): DecisionChannel | null {
  if (channelFlag === undefined) return null;
  const channel = Object.values(DecisionChannel).find((candidate) => candidate === channelFlag);
  if (!channel) throw new DecisionRequestError(`--channel must be one of ${Object.values(DecisionChannel).sort().join(", ")}`);
  return channel;
}

/**
 * `muggle decision post` — ask a decision in the owner's channel: prints `DECISION-POSTED` for a PR comment, a
 * spec-document block or a Linear issue comment (recorded open in the slot), or `DECISION-CHAT` with the question to
 * ask in chat on the lines under it. With `--channel pr`, each `--thread` copies the decision into that review thread.
 */
export function decisionPostCommand(flags: DecisionPostFlags, deps: DecisionDeps = defaultDecisionDeps()): void {
  try {
    const outcome = postDecision(
      {
        slotPath: resolveSlotPath(flags.slot),
        repo: flags.repo,
        prNumber: parsePrNumber(flags.pr),
        decisionId: flags.id,
        question: flags.question,
        options: flags.option ?? [],
        defaultOption: parseDefaultOption(flags.default),
        defaultAfterSeconds: parseDefaultAfter(flags.defaultAfter),
        blocks: flags.blocks,
        channelOverride: parseChannel(flags.channel),
        fallbackReason: flags.fallbackReason ?? null,
        threadCommentIds: parseThreadCommentIds(flags.thread),
        workingDirectory: process.cwd(),
      },
      deps,
    );
    const fallbackReportLine = formatDecisionFallbackReportLine(outcome);
    const reportLines = fallbackReportLine === null ? [] : [fallbackReportLine];
    process.stdout.write(`${[formatDecisionPostedLine(outcome), ...reportLines, ...outcome.chatQuestionLines].join("\n")}\n`);
    for (const warning of outcome.warnings) warnWith(warning);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/**
 * `muggle decision read` — settle a slot's decisions from the PR's answers, spec blocks and Linear issue threads;
 * prints one `DECISION` line each. A decision it could not settle this time is a stderr line with exit 0; exit 1 only
 * for an unknown id or a PR none of whose answers could be read.
 */
export function decisionReadCommand(flags: DecisionReadFlags, deps: DecisionDeps = defaultDecisionDeps()): void {
  try {
    const outcome = readDecisions(
      {
        slotPath: resolveSlotPath(flags.slot),
        repo: flags.repo,
        prNumber: parsePrNumber(flags.pr),
        decisionId: flags.id ?? null,
        workingDirectory: process.cwd(),
      },
      deps,
    );
    for (const readout of outcome.readouts) process.stdout.write(`${formatDecisionReadLine(readout)}\n`);
    for (const warning of outcome.warnings) warnWith(warning);
    for (const failure of outcome.failures) failWith(failure);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}
