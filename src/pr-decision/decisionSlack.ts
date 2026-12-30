import { randomUUID } from "crypto";
import { GatewayError, McpErrorCode } from "../../packages/mcps/src/mcp/e2e/types.js";
import { getPromptServiceClient } from "../../packages/mcps/src/mcp/e2e/upstream-client.js";
import { MUGGLE_TEST_PREFIX, SLACK_DECISIONS_SEGMENT } from "../../packages/mcps/src/mcp/tools/e2e/upstream-route-constants.js";
import { getCallerCredentialsAsync } from "../../packages/mcps/src/shared/auth.js";
import {
  SLACK_CHANNEL_NOT_SET_REASON,
  SLACK_DECISION_SETTLE_SEGMENT,
  SLACK_FORBIDDEN_REASON,
  SLACK_NOT_CONNECTED_REASON,
  SLACK_NOT_SIGNED_IN_REASON,
  SLACK_POST_UNRECOGNIZED_ANSWER,
  SLACK_READ_UNRECOGNIZED_ANSWER,
  SLACK_SETTLE_UNRECOGNIZED_ANSWER,
  SLACK_UNREACHABLE_REASON_PREFIX,
} from "./constants.js";
import {
  SlackDecisionErrorCode,
  SlackDecisionReadStatus,
  SlackDecisionSettleStatus,
  SlackDecisionState,
  type SlackDecision,
  type SlackDecisionAnswer,
  type SlackDecisionPostRequest,
  type SlackDecisionPostResult,
  type SlackDecisionReadResult,
  type SlackDecisionSettlement,
  type SlackDecisionSettleResult,
} from "./types.js";

function slackDecisionsPath(projectId: string): string {
  return `${MUGGLE_TEST_PREFIX}/projects/${encodeURIComponent(projectId)}/${SLACK_DECISIONS_SEGMENT}`;
}

function slackDecisionPath(projectId: string, slackDecisionId: string): string {
  return `${slackDecisionsPath(projectId)}/${encodeURIComponent(slackDecisionId)}`;
}

function failureMessage(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

// The upstream client refuses to call without stored credentials, and maps an expired login's 401, to the same code.
function isSignInFailure(failure: unknown): boolean {
  return failure instanceof GatewayError && failure.code === McpErrorCode.UNAUTHORIZED;
}

function slackPostFailureReason(failure: unknown): string {
  if (isSignInFailure(failure)) return SLACK_NOT_SIGNED_IN_REASON;
  if (failure instanceof GatewayError) {
    const upstreamErrorCode = failure.details?.code;
    if (upstreamErrorCode === SlackDecisionErrorCode.NotConnected) return SLACK_NOT_CONNECTED_REASON;
    if (upstreamErrorCode === SlackDecisionErrorCode.ChannelNotSet) return SLACK_CHANNEL_NOT_SET_REASON;
    if (failure.code === McpErrorCode.FORBIDDEN) return SLACK_FORBIDDEN_REASON;
  }
  return `${SLACK_UNREACHABLE_REASON_PREFIX}${failureMessage(failure)}`;
}

/**
 * Posts a decision to the Slack channel of its Muggle Test project through prompt-service, signed in with the stored
 * Muggle API key or login. A post that does not land is never thrown: it comes back with the reason the decision is
 * asked elsewhere.
 *
 * Output shape: `{ posted: true, slackDecisionId: "sd-41", permalink: "https://acme.slack.com/archives/C01/p1767..." }`
 * or `{ posted: false, reason: "the project's Slack connection has no channel" }`
 */
export async function postSlackDecision(slackRequest: SlackDecisionPostRequest): Promise<SlackDecisionPostResult> {
  try {
    const upstreamResponse = await getPromptServiceClient().execute<Partial<SlackDecision>>(
      {
        method: "POST",
        path: slackDecisionsPath(slackRequest.projectId),
        body: {
          decisionId: slackRequest.decisionId,
          slot: slackRequest.slot,
          question: slackRequest.question,
          options: slackRequest.options,
          defaultIndex: slackRequest.defaultIndex,
          blocks: slackRequest.blocks,
          defaultAppliesAt: slackRequest.defaultAppliesAt,
        },
      },
      await getCallerCredentialsAsync(),
      randomUUID(),
    );
    const { slackDecisionId, permalink } = upstreamResponse.data ?? {};
    if (typeof slackDecisionId !== "string" || slackDecisionId === "") {
      return { posted: false, reason: `${SLACK_UNREACHABLE_REASON_PREFIX}${SLACK_POST_UNRECOGNIZED_ANSWER}` };
    }
    return { posted: true, slackDecisionId: slackDecisionId, permalink: typeof permalink === "string" ? permalink : "" };
  } catch (failure) {
    return { posted: false, reason: slackPostFailureReason(failure) };
  }
}

function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate);
}

// Exactly one of an option's index and free text, so an answer maps onto one choice.
function isWellFormedSlackAnswer(answer: unknown): answer is SlackDecisionAnswer {
  if (!isRecord(answer) || typeof answer.answeredAt !== "number") return false;
  const { choiceIndex, otherText } = answer;
  const isOptionChosen = typeof choiceIndex === "number" && Number.isInteger(choiceIndex) && choiceIndex >= 0 && otherText === null;
  const isTextGiven = choiceIndex === null && typeof otherText === "string" && otherText.trim() !== "";
  return isOptionChosen || isTextGiven;
}

// The read branches on `state` and maps `answer`, so a body that is not the decision asked for, or whose answer does
// not name one choice, must not pass for one.
function isWellFormedSlackDecision(body: unknown, slackDecisionId: string): body is SlackDecision {
  if (!isRecord(body) || body.slackDecisionId !== slackDecisionId) return false;
  if (body.state === SlackDecisionState.Open) return true;
  return body.state === SlackDecisionState.Answered && isWellFormedSlackAnswer(body.answer);
}

/**
 * Reads one decision posted to a project's Slack channel, with its answer once someone gave one. A read that fails, or
 * that answers with anything but this decision with a state and a single-choice answer, is never thrown: it comes back
 * unreadable with the reason.
 *
 * Output shape: `{ status: "found", decision: { slackDecisionId: "sd-41", state: "answered", answer: { choiceIndex: 0,
 * otherText: null, slackUserId: "U01", slackUserName: "ada", answeredAt: 1767000060000 }, ... }, reason: null }`
 */
export async function readSlackDecision(projectId: string, slackDecisionId: string): Promise<SlackDecisionReadResult> {
  try {
    const upstreamResponse = await getPromptServiceClient().execute<unknown>(
      { method: "GET", path: slackDecisionPath(projectId, slackDecisionId) },
      await getCallerCredentialsAsync(),
      randomUUID(),
    );
    if (!isWellFormedSlackDecision(upstreamResponse.data, slackDecisionId)) {
      return { status: SlackDecisionReadStatus.Unreadable, decision: null, reason: SLACK_READ_UNRECOGNIZED_ANSWER };
    }
    return { status: SlackDecisionReadStatus.Found, decision: upstreamResponse.data, reason: null };
  } catch (failure) {
    if (failure instanceof GatewayError && failure.code === McpErrorCode.NOT_FOUND) {
      return { status: SlackDecisionReadStatus.NotFound, decision: null, reason: null };
    }
    return {
      status: SlackDecisionReadStatus.Unreadable,
      decision: null,
      reason: isSignInFailure(failure) ? SLACK_NOT_SIGNED_IN_REASON : failureMessage(failure),
    };
  }
}

/**
 * Tells prompt-service the answer a decision asked in Slack took outside Slack — a reply on the PR, or its default — so
 * it records that answer and marks the message answered. When Slack recorded an answer first, that answer comes back
 * instead, null when prompt-service sent none recognisable. A settle that does not land is never thrown: it comes back
 * failed with the reason.
 *
 * Output shape: `{ status: "settled", answer: null, reason: null }`, `{ status: "already-answered", answer: {
 * choiceIndex: 0, otherText: null, slackUserId: "U01", slackUserName: "ada", answeredAt: 1767000060000 }, reason: null }`
 * or `{ status: "failed", answer: null, reason: "Upstream connection error: ECONNREFUSED" }`
 */
export async function settleSlackDecision(
  projectId: string,
  slackDecisionId: string,
  settlement: SlackDecisionSettlement,
): Promise<SlackDecisionSettleResult> {
  try {
    await getPromptServiceClient().execute<unknown>(
      {
        method: "POST",
        path: `${slackDecisionPath(projectId, slackDecisionId)}/${SLACK_DECISION_SETTLE_SEGMENT}`,
        body: { choiceIndex: settlement.choiceIndex, otherText: settlement.otherText, settledBy: settlement.settledBy },
      },
      await getCallerCredentialsAsync(),
      randomUUID(),
    );
    return { status: SlackDecisionSettleStatus.Settled, answer: null, reason: null };
  } catch (failure) {
    if (failure instanceof GatewayError && failure.details?.code === SlackDecisionErrorCode.AlreadyAnswered) {
      const firstAnswer = failure.details.answer;
      return isWellFormedSlackAnswer(firstAnswer)
        ? { status: SlackDecisionSettleStatus.AlreadyAnswered, answer: firstAnswer, reason: null }
        : { status: SlackDecisionSettleStatus.AlreadyAnswered, answer: null, reason: SLACK_SETTLE_UNRECOGNIZED_ANSWER };
    }
    return {
      status: SlackDecisionSettleStatus.Failed,
      answer: null,
      reason: isSignInFailure(failure) ? SLACK_NOT_SIGNED_IN_REASON : failureMessage(failure),
    };
  }
}
