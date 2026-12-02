import { defaultGhRunner } from "../pr-walkthrough/gh.js";
import { parseDurationSeconds, resolveSlotPath } from "../pr-decision/decisionFlags.js";
import {
  DecisionRequestError,
  formatDecisionPostedLine,
  formatDecisionReadLine,
  postDecision,
  readDecisions,
} from "../pr-decision/decisionService.js";
import type { DecisionDeps } from "../pr-decision/types.js";
import type { DecisionPostFlags, DecisionReadFlags } from "./decision-types.js";

function failWith(message: string): void {
  process.stderr.write(`muggle decision: ${message}\n`);
  process.exitCode = 1;
}

function defaultDecisionDeps(): DecisionDeps {
  return { runGh: defaultGhRunner, nowEpochSeconds: () => Math.floor(Date.now() / 1000) };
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

/** `muggle decision post` — post a decision comment on a PR and record it open in the slot; prints `DECISION-POSTED`. */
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
      },
      deps,
    );
    process.stdout.write(`${formatDecisionPostedLine(flags.id, outcome.posted)}\n`);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/** `muggle decision read` — settle a slot's decisions from the PR's answers; prints one `DECISION` line each. */
export function decisionReadCommand(flags: DecisionReadFlags, deps: DecisionDeps = defaultDecisionDeps()): void {
  try {
    const outcome = readDecisions(
      {
        slotPath: resolveSlotPath(flags.slot),
        repo: flags.repo,
        prNumber: parsePrNumber(flags.pr),
        decisionId: flags.id ?? null,
      },
      deps,
    );
    for (const readout of outcome.readouts) process.stdout.write(`${formatDecisionReadLine(readout)}\n`);
    for (const failure of outcome.failures) failWith(failure);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}
