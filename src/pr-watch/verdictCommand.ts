import { join } from "path";
import { createLinearRunner } from "../pr-decision/linearRunner.js";
import type { LinearRunner } from "../pr-decision/types.js";
import { resolveArmFloorEvidence } from "./armFloors.js";
import { resolvePostMergeWatch } from "./buildDecisionWatch.js";
import {
  BODY_REVIEWS_FLAG,
  CI_FLAG,
  CONVERSATION_COMMENTS_FLAG,
  HEAD_FLAG,
  LAST_SEEN_FILE_NAME,
  PR_KEY_FLAG,
  PR_WATCH_VERDICT_USAGE,
  REBASE_DUE_FLAG,
  REBASE_DUE_YES,
  REBASE_KEY_FLAG,
  SLOT_FLAG,
  UNANSWERED_THREADS_FLAG,
  USAGE_EXIT_CODE,
} from "./constants.js";
import { isForwardStagesInFlight } from "./forwardHold.js";
import { formatOpenDecisions, formatOpenDocumentDecisions, formatOpenTicketDecisions } from "./openDecisions.js";
import { lastSeenEntryFor, readSlotText } from "./slotFiles.js";
import { resolveTicketAnswerLines } from "./ticketAnswers.js";
import { resolveWatchTickVerdict } from "./tickVerdict.js";
import { parseFeedbackIdList, parseUnansweredThreadComments } from "./unhandledFeedback.js";
import {
  CiRollupBucket,
  PrWatchVerdictCommand,
  type PrWatchVerdictArguments,
  type PrWatchVerdictOutcome,
  type WatchPreferences,
} from "./types.js";

/** The `--flag value` pairs after the subcommand; a flag with no value reads as empty. */
export function parseVerdictArguments(flagTokens: string[]): PrWatchVerdictArguments {
  const parsed: PrWatchVerdictArguments = {};
  for (let index = 0; index < flagTokens.length; index += 1) {
    const token = flagTokens[index];
    if (!token.startsWith("--")) continue;
    const next = flagTokens[index + 1];
    const hasValue = next !== undefined && !next.startsWith("--");
    parsed[token.slice(2)] = hasValue ? next : "";
    if (hasValue) index += 1;
  }
  return parsed;
}

const usageFailure = (problem: string): PrWatchVerdictOutcome => ({
  stdout: "",
  stderr: `pr-watch-verdict: ${problem}\n${PR_WATCH_VERDICT_USAGE}\n`,
  exitCode: USAGE_EXIT_CODE,
});

/**
 * Run one `pr-watch-verdict.mjs` invocation against a slot's `last_seen.json` text.
 *
 * Output shape: `arm-floors` prints
 * `REBASE_ATTEMPTED=0\nCI_SETTLED=1\nBLOCKED_CIDIGEST=<digest>\nCI_RETRY_AT=<epoch seconds>\nREBASE_BUDGET_EXHAUSTED=0\n` then
 * `UNHANDLED_REVIEW_IDS=41 57\nUNHANDLED_CONVERSATION_IDS=\nREVIEW_FLOOR_CEILING=40\nCOMMENT_FLOOR_CEILING=\n` and
 * `CONVERSATION_FLOOR_CEILING=\nFORWARD_HOLD=0\nOPEN_DECISIONS=e2e-repair:6809364360\nOPEN_DOC_DECISIONS=retry-policy:docs/specs/retry.md\n`
 * and `OPEN_TICKET_DECISIONS=rollout:8d1f0c2e-3a4b-4c5d-9e6f-7a8b9c0d1e2f\n` — a ceiling is empty when nothing below
 * it is unhandled;
 * `tick` prints `VERDICT=dispatch-rebase\n`;
 * `forward-hold` prints `FORWARD_HOLD=1\n`;
 * `post-merge-watch` prints `POST_MERGE_WATCH=settle\nBUILD_DECISION=build-after-design\nBUILD_DECISION_CHOICE=1\n`
 * — the last two empty unless the state is `settle`;
 * `ticket-answers` reads the `--slot`'s own `last_seen.json`, not `lastSeenJson`, and prints
 * `ANSWERED id=rollout choice=2\n` or `ERROR <reason>\n`, exiting 0 either way.
 */
export function runPrWatchVerdictCommand(
  commandLine: string[],
  lastSeenJson: string,
  resolvePreferences: () => WatchPreferences,
  nowEpochSeconds: number = Math.floor(Date.now() / 1000),
  resolveLinearRunner: () => LinearRunner | null = () => createLinearRunner(process.env),
): PrWatchVerdictOutcome {
  const [subcommand, ...flagTokens] = commandLine;
  const flags = parseVerdictArguments(flagTokens);
  const prKey = flags[PR_KEY_FLAG];
  if (!prKey) return usageFailure(`--${PR_KEY_FLAG} is required`);
  const lastSeenEntry = lastSeenEntryFor(lastSeenJson, prKey);
  const headSha = flags[HEAD_FLAG] ?? "";
  const rebaseKey = flags[REBASE_KEY_FLAG] ?? "";

  if (subcommand === PrWatchVerdictCommand.ArmFloors) {
    const evidence = resolveArmFloorEvidence(lastSeenEntry, headSha, rebaseKey, resolvePreferences().maxCatchUpRebases, {
      bodyOnlyReviewIds: parseFeedbackIdList(flags[BODY_REVIEWS_FLAG] ?? ""),
      conversationCommentIds: parseFeedbackIdList(flags[CONVERSATION_COMMENTS_FLAG] ?? ""),
      unansweredThreadComments: parseUnansweredThreadComments(flags[UNANSWERED_THREADS_FLAG] ?? ""),
    }, nowEpochSeconds);
    const { unhandledFeedback } = evidence;
    return {
      stdout:
        `REBASE_ATTEMPTED=${evidence.isRebaseKeyAttempted ? 1 : 0}\n` +
        `CI_SETTLED=${evidence.isCiHeadSettled ? 1 : 0}\n` +
        `BLOCKED_CIDIGEST=${evidence.blockedCiDigest}\n` +
        `CI_RETRY_AT=${evidence.ciRetryAt}\n` +
        `REBASE_BUDGET_EXHAUSTED=${evidence.isRebaseBudgetExhausted ? 1 : 0}\n` +
        `UNHANDLED_REVIEW_IDS=${unhandledFeedback.reviewIds.join(" ")}\n` +
        `UNHANDLED_CONVERSATION_IDS=${unhandledFeedback.conversationCommentIds.join(" ")}\n` +
        `REVIEW_FLOOR_CEILING=${unhandledFeedback.reviewFloorCeiling ?? ""}\n` +
        `COMMENT_FLOOR_CEILING=${unhandledFeedback.commentFloorCeiling ?? ""}\n` +
        `CONVERSATION_FLOOR_CEILING=${unhandledFeedback.conversationFloorCeiling ?? ""}\n` +
        `FORWARD_HOLD=${evidence.isForwardHold ? 1 : 0}\n` +
        `OPEN_DECISIONS=${formatOpenDecisions(evidence.openDecisions)}\n` +
        `OPEN_DOC_DECISIONS=${formatOpenDocumentDecisions(evidence.openDocumentDecisions)}\n` +
        `OPEN_TICKET_DECISIONS=${formatOpenTicketDecisions(evidence.openTicketDecisions)}\n`,
      stderr: "",
      exitCode: 0,
    };
  }

  if (subcommand === PrWatchVerdictCommand.Tick) {
    const ciBucket = Object.values(CiRollupBucket).find((bucket) => bucket === flags[CI_FLAG]);
    if (!ciBucket) return usageFailure(`--${CI_FLAG} must be one of ${Object.values(CiRollupBucket).join(", ")}`);
    if (!headSha || !rebaseKey) return usageFailure(`--${HEAD_FLAG} and --${REBASE_KEY_FLAG} are required`);
    const verdict = resolveWatchTickVerdict(
      lastSeenEntry,
      { headSha: headSha, rebaseKey: rebaseKey, isRebaseDue: flags[REBASE_DUE_FLAG] === REBASE_DUE_YES, ciBucket: ciBucket, nowEpochSeconds: nowEpochSeconds },
      resolvePreferences(),
    );
    return { stdout: `VERDICT=${verdict}\n`, stderr: "", exitCode: 0 };
  }

  if (subcommand === PrWatchVerdictCommand.ForwardHold) {
    return { stdout: `FORWARD_HOLD=${isForwardStagesInFlight(lastSeenEntry) ? 1 : 0}\n`, stderr: "", exitCode: 0 };
  }

  if (subcommand === PrWatchVerdictCommand.PostMergeWatch) {
    const postMergeWatch = resolvePostMergeWatch(lastSeenEntry, nowEpochSeconds);
    return {
      stdout:
        `POST_MERGE_WATCH=${postMergeWatch.state}\n` +
        `BUILD_DECISION=${postMergeWatch.decisionId ?? ""}\n` +
        `BUILD_DECISION_CHOICE=${postMergeWatch.choice ?? ""}\n`,
      stderr: "",
      exitCode: 0,
    };
  }

  if (subcommand === PrWatchVerdictCommand.TicketAnswers) {
    const slotPath = flags[SLOT_FLAG];
    if (!slotPath) return usageFailure(`--${SLOT_FLAG} is required`);
    const slotEntry = lastSeenEntryFor(readSlotText(join(slotPath, LAST_SEEN_FILE_NAME)), prKey);
    const answerLines = resolveTicketAnswerLines(slotEntry, resolveLinearRunner);
    return { stdout: answerLines.map((line) => `${line}\n`).join(""), stderr: "", exitCode: 0 };
  }

  return usageFailure(`unknown subcommand ${subcommand ?? "(none)"}`);
}
