import { describe, expect, it } from "vitest";
import { PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import { isChatReachable } from "../../pr-decision/chatReachability.js";
import { fallBackFromIm, resolveDecisionChannel } from "../../pr-decision/decisionChannel.js";
import { DecisionChannel } from "../../pr-decision/types.js";

const SPEC_PATH = "docs/specs/fix-login.md";
const PROJECT_ID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";

const attendedChat = {
  preferredChannel: PreferenceValue.Chat,
  preferredDocument: PreferenceValue.Auto,
  specDocumentPath: SPEC_PATH,
  isSpecDocumentAtHead: true,
  isChatReachable: true,
  projectId: null,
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

  it("im with a resolved project resolves to im", () => {
    expect(resolveDecisionChannel({ ...attendedChat, preferredChannel: PreferenceValue.Im, projectId: PROJECT_ID })).toEqual({
      channel: DecisionChannel.Im,
      documentPath: null,
      fallbackFrom: null,
      fallbackReason: null,
    });
  });

  it("im with no resolved project falls back to the document: \"no Muggle project is resolved for this change\"", () => {
    expect(resolveDecisionChannel({ ...attendedChat, preferredChannel: PreferenceValue.Im })).toEqual({
      channel: DecisionChannel.SpecDocument,
      documentPath: SPEC_PATH,
      fallbackFrom: DecisionChannel.Im,
      fallbackReason: "no Muggle project is resolved for this change",
    });
  });

  it("an im fallback keeps im as its origin and joins the document's own fallback reason", () => {
    const imInput = { ...attendedChat, preferredChannel: PreferenceValue.Im, projectId: PROJECT_ID, isSpecDocumentAtHead: false };
    expect(fallBackFromIm(imInput, "the project has no Slack connection")).toEqual({
      channel: DecisionChannel.PullRequest,
      documentPath: null,
      fallbackFrom: DecisionChannel.Im,
      fallbackReason: `the project has no Slack connection, and the spec document \`${SPEC_PATH}\` is not on the pull request's head branch`,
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
