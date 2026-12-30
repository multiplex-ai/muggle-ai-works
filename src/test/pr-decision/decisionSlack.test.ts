import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { postSlackDecision, readSlackDecision, settleSlackDecision } from "../../pr-decision/decisionSlack.js";
import {
  SlackDecisionReadStatus,
  SlackDecisionSettledBy,
  SlackDecisionSettleStatus,
  SlackDecisionState,
  type SlackDecisionPostRequest,
  type SlackDecisionSettlement,
} from "../../pr-decision/types.js";

const upstreamTarget = vi.hoisted(() => ({ baseUrl: "" }));
const storedCredentials = vi.hoisted(() => ({ current: {} as { bearerToken?: string; apiKey?: string } }));

vi.mock("../../../packages/mcps/src/shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: upstreamTarget.baseUrl, requestTimeoutMs: 5000, workflowTimeoutMs: 5000 },
  }),
}));

vi.mock("../../../packages/mcps/src/shared/logger.js", () => {
  const noop = () => undefined;
  const silentLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => silentLogger };
  return { getLogger: () => silentLogger, createChildLogger: () => silentLogger, resetLogger: noop };
});

vi.mock("../../../packages/mcps/src/shared/auth.js", () => ({
  getCallerCredentialsAsync: async () => storedCredentials.current,
}));

interface ReceivedUpstreamRequest {
  method: string;
  url: string;
  apiKeyHeader: string | undefined;
  authorizationHeader: string | undefined;
  body: unknown;
}

interface PlannedUpstreamResponse {
  statusCode: number;
  body: unknown;
  /** Drop the connection instead of answering. */
  isConnectionDropped?: boolean;
}

const PROJECT_ID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const SLACK_DECISION_ID = "sd-41";
const PERMALINK = "https://acme.slack.com/archives/C01/p1767000000000100";
const DECISIONS_PATH = `/v1/protected/muggle-test/projects/${PROJECT_ID}/slack/decisions`;

const postRequest: SlackDecisionPostRequest = {
  projectId: PROJECT_ID,
  decisionId: "e2e-repair",
  slot: "fix-login",
  question: "Two E2E cases still fail. Proceed how?",
  options: ["Repair again", "Ship with [E2E FAILING]"],
  defaultIndex: 1,
  blocks: "e2e-decision",
  defaultAppliesAt: "2026-12-02T10:00:00.000Z",
};

const receivedRequests: ReceivedUpstreamRequest[] = [];
let plannedResponse: PlannedUpstreamResponse;
let upstreamServer: Server;

const readJsonBodyAsync = async (request: IncomingMessage): Promise<unknown> => {
  const bodyChunks: Buffer[] = [];
  for await (const bodyChunk of request) bodyChunks.push(bodyChunk as Buffer);
  const bodyText = Buffer.concat(bodyChunks).toString("utf-8");
  return bodyText === "" ? null : JSON.parse(bodyText);
};

beforeAll(async () => {
  upstreamServer = createServer(async (request, response) => {
    receivedRequests.push({
      method: request.method ?? "",
      url: request.url ?? "",
      apiKeyHeader: request.headers["x-api-key"] as string | undefined,
      authorizationHeader: request.headers.authorization,
      body: await readJsonBodyAsync(request),
    });
    if (plannedResponse.isConnectionDropped) {
      request.socket.destroy();
      return;
    }
    response.writeHead(plannedResponse.statusCode, { "Content-Type": "application/json" });
    response.end(JSON.stringify(plannedResponse.body));
  });
  await new Promise<void>((resolve) => upstreamServer.listen(0, "127.0.0.1", resolve));
  upstreamTarget.baseUrl = `http://127.0.0.1:${(upstreamServer.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => upstreamServer.close(() => resolve()));
});

beforeEach(() => {
  receivedRequests.length = 0;
  storedCredentials.current = { apiKey: "mk_test_key" };
  plannedResponse = { statusCode: 201, body: { slackDecisionId: SLACK_DECISION_ID, channelName: "decisions", permalink: PERMALINK } };
});

describe("postSlackDecision", () => {
  it("posts the decision to the project's Slack decisions route with the stored API key", async () => {
    expect(await postSlackDecision(postRequest)).toEqual({ posted: true, slackDecisionId: SLACK_DECISION_ID, permalink: PERMALINK });
    expect(receivedRequests).toEqual([
      {
        method: "POST",
        url: DECISIONS_PATH,
        apiKeyHeader: "mk_test_key",
        authorizationHeader: undefined,
        body: {
          decisionId: "e2e-repair",
          slot: "fix-login",
          question: "Two E2E cases still fail. Proceed how?",
          options: ["Repair again", "Ship with [E2E FAILING]"],
          defaultIndex: 1,
          blocks: "e2e-decision",
          defaultAppliesAt: "2026-12-02T10:00:00.000Z",
        },
      },
    ]);
  });

  it("signs in with the stored login when no API key is stored", async () => {
    storedCredentials.current = { bearerToken: "login-token" };
    await postSlackDecision(postRequest);
    expect(receivedRequests[0]).toMatchObject({ apiKeyHeader: undefined, authorizationHeader: "Bearer login-token" });
  });

  it("falls back without calling prompt-service when nothing is stored: \"you are not signed in to Muggle\"", async () => {
    storedCredentials.current = {};
    expect(await postSlackDecision(postRequest)).toEqual({ posted: false, reason: "you are not signed in to Muggle" });
    expect(receivedRequests).toEqual([]);
  });

  it("an expired login falls back: \"you are not signed in to Muggle\"", async () => {
    plannedResponse = { statusCode: 401, body: { error: "Unauthorized" } };
    expect(await postSlackDecision(postRequest)).toEqual({ posted: false, reason: "you are not signed in to Muggle" });
  });

  it("im on SLACK_NOT_CONNECTED falls back: \"the project has no Slack connection\"", async () => {
    plannedResponse = {
      statusCode: 409,
      body: { error: "Conflict", code: "SLACK_NOT_CONNECTED", message: "Slack is not connected to this project" },
    };
    expect(await postSlackDecision(postRequest)).toEqual({ posted: false, reason: "the project has no Slack connection" });
  });

  it("im on SLACK_CHANNEL_NOT_SET falls back: \"the project's Slack connection has no channel\"", async () => {
    plannedResponse = {
      statusCode: 409,
      body: { error: "Conflict", code: "SLACK_CHANNEL_NOT_SET", message: "No Slack channel is set for this project" },
    };
    expect(await postSlackDecision(postRequest)).toEqual({ posted: false, reason: "the project's Slack connection has no channel" });
  });

  it("im on 403 falls back: \"you cannot view the project's Slack connection\"", async () => {
    plannedResponse = { statusCode: 403, body: { error: "Forbidden", code: "FORBIDDEN", message: "Missing VIEW_PROJECT" } };
    expect(await postSlackDecision(postRequest)).toEqual({ posted: false, reason: "you cannot view the project's Slack connection" });
  });

  it("im on a 502 falls back: \"Slack could not be reached: <message>\"", async () => {
    plannedResponse = {
      statusCode: 502,
      body: { error: "Bad Gateway", code: "SLACK_POST_FAILED", message: "Slack refused the message: channel_not_found" },
    };
    expect(await postSlackDecision(postRequest)).toEqual({
      posted: false,
      reason: "Slack could not be reached: Slack refused the message: channel_not_found",
    });
  });

  it("im on a network error falls back: \"Slack could not be reached: <message>\"", async () => {
    plannedResponse = { statusCode: 0, body: null, isConnectionDropped: true };
    const result = await postSlackDecision(postRequest);
    expect(result.posted).toBe(false);
    expect(result.posted === false && result.reason).toMatch(/^Slack could not be reached: Upstream connection error: /);
  });
});

describe("readSlackDecision", () => {
  const answeredDecision = {
    slackDecisionId: SLACK_DECISION_ID,
    projectId: PROJECT_ID,
    decisionId: "e2e-repair",
    slot: "fix-login",
    question: "Two E2E cases still fail. Proceed how?",
    options: ["Repair again", "Ship with [E2E FAILING]"],
    defaultIndex: 1,
    blocks: "e2e-decision",
    defaultAppliesAt: "2026-12-02T10:00:00.000Z",
    slackChannelId: "C01",
    slackMessageTs: "1767000000.000100",
    permalink: PERMALINK,
    state: "answered",
    answer: { choiceIndex: 0, otherText: null, slackUserId: "U01", slackUserName: "ada", answeredAt: 1767000060000 },
    createdAt: 1767000000000,
  };

  it("reads the decision and its answer", async () => {
    plannedResponse = { statusCode: 200, body: answeredDecision };
    const result = await readSlackDecision(PROJECT_ID, SLACK_DECISION_ID);
    expect(result).toEqual({ status: SlackDecisionReadStatus.Found, decision: answeredDecision, reason: null });
    expect(result.decision?.state).toBe(SlackDecisionState.Answered);
    expect(receivedRequests[0]).toMatchObject({ method: "GET", url: `${DECISIONS_PATH}/${SLACK_DECISION_ID}`, apiKeyHeader: "mk_test_key" });
  });

  it("reports a decision prompt-service does not hold as not found", async () => {
    plannedResponse = { statusCode: 404, body: { error: "Not Found", message: "Slack decision not found" } };
    expect(await readSlackDecision(PROJECT_ID, SLACK_DECISION_ID)).toEqual({
      status: SlackDecisionReadStatus.NotFound,
      decision: null,
      reason: null,
    });
  });

  it("reports a body with no recognisable state, Slack decision id or answer as unreadable", async () => {
    const malformedBodies: unknown[] = [
      { ...answeredDecision, state: "pending" },
      { ...answeredDecision, slackDecisionId: undefined },
      { ...answeredDecision, slackDecisionId: "sd-other" },
      { ...answeredDecision, answer: null },
      { ...answeredDecision, answer: { ...answeredDecision.answer, choiceIndex: -1 } },
      { ...answeredDecision, answer: { ...answeredDecision.answer, choiceIndex: null } },
      "not a decision",
    ];
    for (const malformedBody of malformedBodies) {
      plannedResponse = { statusCode: 200, body: malformedBody };
      expect(await readSlackDecision(PROJECT_ID, SLACK_DECISION_ID)).toEqual({
        status: SlackDecisionReadStatus.Unreadable,
        decision: null,
        reason: "prompt-service answered without a recognisable Slack decision",
      });
    }
  });

  it("reads an open decision, which carries no answer", async () => {
    const openDecision = { ...answeredDecision, state: "open", answer: null };
    plannedResponse = { statusCode: 200, body: openDecision };
    expect(await readSlackDecision(PROJECT_ID, SLACK_DECISION_ID)).toEqual({
      status: SlackDecisionReadStatus.Found,
      decision: openDecision,
      reason: null,
    });
  });

  it("reports why a read failed", async () => {
    plannedResponse = { statusCode: 500, body: { error: "Firestore unavailable" } };
    expect(await readSlackDecision(PROJECT_ID, SLACK_DECISION_ID)).toEqual({
      status: SlackDecisionReadStatus.Unreadable,
      decision: null,
      reason: "Firestore unavailable",
    });
    storedCredentials.current = {};
    expect(await readSlackDecision(PROJECT_ID, SLACK_DECISION_ID)).toEqual({
      status: SlackDecisionReadStatus.Unreadable,
      decision: null,
      reason: "you are not signed in to Muggle",
    });
  });
});

describe("settleSlackDecision", () => {
  const settlement: SlackDecisionSettlement = { choiceIndex: 1, otherText: null, settledBy: SlackDecisionSettledBy.Default };
  const slackFirstAnswer = { choiceIndex: 0, otherText: null, slackUserId: "U01", slackUserName: "ada", answeredAt: 1767000060000 };

  it("posts the answer to the decision's settle route", async () => {
    plannedResponse = { statusCode: 200, body: { slackDecisionId: SLACK_DECISION_ID, state: "answered" } };
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toEqual({
      status: SlackDecisionSettleStatus.Settled,
      answer: null,
      reason: null,
    });
    expect(receivedRequests[0]).toMatchObject({
      method: "POST",
      url: `${DECISIONS_PATH}/${SLACK_DECISION_ID}/settle`,
      apiKeyHeader: "mk_test_key",
      body: { choiceIndex: 1, otherText: null, settledBy: "default" },
    });
  });

  it("returns the answer Slack recorded first on a 409", async () => {
    plannedResponse = {
      statusCode: 409,
      body: { error: "already answered", code: "SLACK_DECISION_ALREADY_ANSWERED", message: "already answered", answer: slackFirstAnswer },
    };
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toEqual({
      status: SlackDecisionSettleStatus.AlreadyAnswered,
      answer: slackFirstAnswer,
      reason: null,
    });
  });

  it("returns no answer for a 409 whose answer names no single choice", async () => {
    plannedResponse = {
      statusCode: 409,
      body: { code: "SLACK_DECISION_ALREADY_ANSWERED", message: "already answered", answer: { ...slackFirstAnswer, choiceIndex: null } },
    };
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toEqual({
      status: SlackDecisionSettleStatus.AlreadyAnswered,
      answer: null,
      reason: "prompt-service said Slack answered first without a recognisable answer",
    });
  });

  it("reports a 5xx, a dropped connection, a route not yet deployed and a missing login as failed", async () => {
    plannedResponse = { statusCode: 502, body: { error: "Slack refused the update" } };
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toMatchObject({
      status: SlackDecisionSettleStatus.Failed,
      reason: "Slack refused the update",
    });
    plannedResponse = { statusCode: 200, body: {}, isConnectionDropped: true };
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toMatchObject({
      status: SlackDecisionSettleStatus.Failed,
      reason: expect.stringContaining("Upstream connection error"),
    });
    plannedResponse = { statusCode: 404, body: { error: "Not Found" } };
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toMatchObject({ status: SlackDecisionSettleStatus.Failed });
    storedCredentials.current = {};
    expect(await settleSlackDecision(PROJECT_ID, SLACK_DECISION_ID, settlement)).toEqual({
      status: SlackDecisionSettleStatus.Failed,
      answer: null,
      reason: "you are not signed in to Muggle",
    });
  });
});
