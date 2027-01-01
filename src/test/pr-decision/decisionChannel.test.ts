import { describe, expect, it } from "vitest";
import { PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import { isChatReachable } from "../../pr-decision/chatReachability.js";
import { LINEAR_KEY_MISSING_REASON } from "../../pr-decision/constants.js";
import { resolveDecisionChannel } from "../../pr-decision/decisionChannel.js";
import { DecisionChannel } from "../../pr-decision/types.js";
import { FAKE_LINEAR_IDENTIFIER, FAKE_LINEAR_ISSUE_ID, FAKE_LINEAR_ISSUE_URL } from "./fakeLinear.js";

const SPEC_PATH = "docs/specs/fix-login.md";

const attendedChat = {
  preferredChannel: PreferenceValue.Chat,
  preferredDocument: PreferenceValue.Auto,
  specDocumentPath: SPEC_PATH,
  isSpecDocumentAtHead: true,
  isChatReachable: true,
  ticketIssue: null,
};

describe("resolveDecisionChannel", () => {
  it("chat reachable resolves to chat", () => {
    expect(resolveDecisionChannel(attendedChat)).toEqual({
      channel: DecisionChannel.Chat,
      documentPath: null,
      fallbackFrom: null,
      fallbackReason: null,
    });
  });

  it("chat in an unattended run resolves to the document, noted", () => {
    const resolved = resolveDecisionChannel({ ...attendedChat, isChatReachable: false });
    expect(resolved).toMatchObject({
      channel: DecisionChannel.SpecDocument,
      documentPath: SPEC_PATH,
      fallbackFrom: DecisionChannel.Chat,
    });
    expect(resolved.fallbackReason).toBe("no one can answer in chat during this run");
  });

  it("auto with a spec at head resolves to spec", () => {
    expect(resolveDecisionChannel({ ...attendedChat, preferredChannel: PreferenceValue.Document })).toEqual({
      channel: DecisionChannel.SpecDocument,
      documentPath: SPEC_PATH,
      fallbackFrom: null,
      fallbackReason: null,
    });
  });

  it("auto with no spec recorded resolves to pr, not noted", () => {
    const withoutSpec = { ...attendedChat, preferredChannel: PreferenceValue.Document, specDocumentPath: null, isSpecDocumentAtHead: false };
    expect(resolveDecisionChannel(withoutSpec)).toEqual({
      channel: DecisionChannel.PullRequest,
      documentPath: null,
      fallbackFrom: null,
      fallbackReason: null,
    });
  });

  it("auto with a recorded spec it cannot use resolves to pr, noted as under spec", () => {
    const documentChannel = { ...attendedChat, preferredChannel: PreferenceValue.Document };
    expect(resolveDecisionChannel({ ...documentChannel, isSpecDocumentAtHead: false })).toEqual({
      channel: DecisionChannel.PullRequest,
      documentPath: null,
      fallbackFrom: DecisionChannel.SpecDocument,
      fallbackReason: `the spec document \`${SPEC_PATH}\` is not on the pull request's head branch`,
    });
    expect(resolveDecisionChannel({ ...documentChannel, specDocumentPath: "../brain/spec.md", isSpecDocumentAtHead: false })).toMatchObject({
      fallbackFrom: DecisionChannel.SpecDocument,
      fallbackReason: "the recorded spec document is not a path in the pull request's repo",
    });
  });

  it("spec missing at head resolves to pr, noted", () => {
    const pinnedSpec = { ...attendedChat, preferredChannel: PreferenceValue.Document, preferredDocument: PreferenceValue.Spec };
    expect(resolveDecisionChannel({ ...pinnedSpec, isSpecDocumentAtHead: false })).toEqual({
      channel: DecisionChannel.PullRequest,
      documentPath: null,
      fallbackFrom: DecisionChannel.SpecDocument,
      fallbackReason: `the spec document \`${SPEC_PATH}\` is not on the pull request's head branch`,
    });
    expect(resolveDecisionChannel({ ...pinnedSpec, specDocumentPath: null, isSpecDocumentAtHead: false })).toMatchObject({
      channel: DecisionChannel.PullRequest,
      fallbackFrom: DecisionChannel.SpecDocument,
      fallbackReason: "the slot records no spec document",
    });
  });

  it("pr preference resolves to pr", () => {
    expect(
      resolveDecisionChannel({ ...attendedChat, preferredChannel: PreferenceValue.Document, preferredDocument: PreferenceValue.Pr }),
    ).toEqual({ channel: DecisionChannel.PullRequest, documentPath: null, fallbackFrom: null, fallbackReason: null });
  });

  it("keeps chat as the fallback origin when the document falls back too", () => {
    const resolved = resolveDecisionChannel({
      ...attendedChat,
      preferredDocument: PreferenceValue.Spec,
      isSpecDocumentAtHead: false,
      isChatReachable: false,
    });
    expect(resolved.channel).toBe(DecisionChannel.PullRequest);
    expect(resolved.fallbackFrom).toBe(DecisionChannel.Chat);
    expect(resolved.fallbackReason).toBe(
      `no one can answer in chat during this run, and the spec document \`${SPEC_PATH}\` is not on the pull request's head branch`,
    );
  });
});

describe("resolveDecisionChannel with a ticket", () => {
  const ticketIssue = { issueId: FAKE_LINEAR_ISSUE_ID, identifier: FAKE_LINEAR_IDENTIFIER, url: FAKE_LINEAR_ISSUE_URL };
  const pinnedTicket = {
    ...attendedChat,
    preferredChannel: PreferenceValue.Document,
    preferredDocument: PreferenceValue.Ticket,
    ticketIssue: null,
  };

  it("resolves to the ticket when Linear has the issue", () => {
    expect(resolveDecisionChannel({ ...pinnedTicket, ticketIssue: ticketIssue })).toEqual({
      channel: DecisionChannel.Ticket,
      documentPath: null,
      fallbackFrom: null,
      fallbackReason: null,
    });
  });

  it("resolves to pr, noted, when no ticket is recorded", () => {
    expect(resolveDecisionChannel(pinnedTicket)).toEqual({
      channel: DecisionChannel.PullRequest,
      documentPath: null,
      fallbackFrom: DecisionChannel.Ticket,
      fallbackReason: "no ticket is recorded for this work",
    });
  });

  it("resolves to pr with Linear's failure as the reason", () => {
    expect(resolveDecisionChannel({ ...pinnedTicket, ticketIssue: { failure: "Linear has no issue ENG-123" } })).toEqual({
      channel: DecisionChannel.PullRequest,
      documentPath: null,
      fallbackFrom: DecisionChannel.Ticket,
      fallbackReason: "Linear has no issue ENG-123",
    });
  });

  it("names the missing key as the reason", () => {
    expect(resolveDecisionChannel({ ...pinnedTicket, ticketIssue: { failure: LINEAR_KEY_MISSING_REASON } })).toMatchObject({
      fallbackFrom: DecisionChannel.Ticket,
      fallbackReason: "LINEAR_API_KEY is not set where this agent runs",
    });
  });

  it("does not look at the ticket under auto, which keeps resolving to the spec", () => {
    expect(resolveDecisionChannel({ ...attendedChat, preferredChannel: PreferenceValue.Document, ticketIssue: ticketIssue })).toEqual({
      channel: DecisionChannel.SpecDocument,
      documentPath: SPEC_PATH,
      fallbackFrom: null,
      fallbackReason: null,
    });
  });

  it("joins the chat reason and the ticket failure when chat is unreachable", () => {
    const resolved = resolveDecisionChannel({
      ...pinnedTicket,
      preferredChannel: PreferenceValue.Chat,
      isChatReachable: false,
      ticketIssue: { failure: "Linear has no issue ENG-123" },
    });
    expect(resolved.channel).toBe(DecisionChannel.PullRequest);
    expect(resolved.fallbackFrom).toBe(DecisionChannel.Chat);
    expect(resolved.fallbackReason).toBe("no one can answer in chat during this run, and Linear has no issue ENG-123");
  });

  it("resolves to the ticket with chat unreachable as the noted origin", () => {
    expect(
      resolveDecisionChannel({ ...pinnedTicket, preferredChannel: PreferenceValue.Chat, isChatReachable: false, ticketIssue: ticketIssue }),
    ).toEqual({
      channel: DecisionChannel.Ticket,
      documentPath: null,
      fallbackFrom: DecisionChannel.Chat,
      fallbackReason: "no one can answer in chat during this run",
    });
  });
});

describe("isChatReachable", () => {
  it("is reachable in an attended session that may ask", () => {
    expect(isChatReachable({}, PreferenceValue.Ask)).toBe(true);
    expect(isChatReachable({ CI: "false", MUGGLE_UNATTENDED: "0" }, undefined)).toBe(true);
  });

  it("is unreachable when the run is unattended, in CI, or chatQuestions is never", () => {
    expect(isChatReachable({ MUGGLE_UNATTENDED: "1" }, PreferenceValue.Ask)).toBe(false);
    expect(isChatReachable({ CI: "true" }, PreferenceValue.Ask)).toBe(false);
    expect(isChatReachable({}, PreferenceValue.Never)).toBe(false);
  });
});
