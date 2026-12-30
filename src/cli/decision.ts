import { getLogger } from "../../packages/mcps/src/shared/logger.js";
import { defaultGhRunner } from "../pr-walkthrough/gh.js";
import { resolvePreferenceValue } from "../pr-watch/watchPreferences.js";
import { parseDurationSeconds, resolveSlotPath } from "../pr-decision/decisionFlags.js";
import { postSlackDecision, readSlackDecision, settleSlackDecision } from "../pr-decision/decisionSlack.js";
import {
  DecisionRequestError,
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

// The upstream client logs every prompt-service call to stderr, where the tick reads each line under exit 0 as a
// decision the read could not settle; the commands report their own failures in their own lines.
function silenceUpstreamLogging(): void {
  getLogger().silent = true;
}

function defaultDecisionDeps(): DecisionDeps {
  return {
    runGh: defaultGhRunner,
    nowEpochSeconds: () => Math.floor(Date.now() / 1000),
    readPreference: (preferenceKey) => resolvePreferenceValue(preferenceKey),
    environment: process.env,
    postSlackDecision: postSlackDecision,
    readSlackDecision: readSlackDecision,
    settleSlackDecision: settleSlackDecision,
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

function parseChannel(channelFlag: string | undefined): DecisionChannel | null {
  if (channelFlag === undefined) return null;
  const channel = Object.values(DecisionChannel).find((candidate) => candidate === channelFlag);
  if (!channel) throw new DecisionRequestError(`--channel must be one of ${Object.values(DecisionChannel).sort().join(", ")}`);
  return channel;
}

/**
 * `muggle decision post` — ask a decision in the owner's channel: prints `DECISION-POSTED` for a PR comment, a
 * spec-document block or a Slack message (recorded open in the slot), or `DECISION-CHAT` with the question to ask in
 * chat on the lines under it.
 */
export async function decisionPostCommand(flags: DecisionPostFlags, deps: DecisionDeps = defaultDecisionDeps()): Promise<void> {
  silenceUpstreamLogging();
  try {
    const outcome = await postDecision(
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
        workingDirectory: process.cwd(),
      },
      deps,
    );
    process.stdout.write(`${[formatDecisionPostedLine(outcome), ...outcome.chatQuestionLines].join("\n")}\n`);
    for (const warning of outcome.warnings) warnWith(warning);
  } catch (error) {
    failWith(error instanceof Error ? error.message : String(error));
  }
}

/**
 * `muggle decision read` — settle a slot's decisions from the PR's answers, spec blocks and Slack answers; prints one
 * `DECISION` line each. A decision it could not settle this time is a stderr line with exit 0; exit 1 only for an
 * unknown id or a PR none of whose answers could be read.
 */
export async function decisionReadCommand(flags: DecisionReadFlags, deps: DecisionDeps = defaultDecisionDeps()): Promise<void> {
  silenceUpstreamLogging();
  try {
    const outcome = await readDecisions(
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
