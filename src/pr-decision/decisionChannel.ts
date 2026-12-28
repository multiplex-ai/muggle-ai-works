import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import { CHAT_UNREACHABLE_REASON, FALLBACK_REASON_JOINER, NO_SPEC_DOCUMENT_REASON } from "./constants.js";
import { DecisionChannel, type DecisionChannelInput, type ResolvedDecisionChannel } from "./types.js";

function specUnavailableReason(specDocumentPath: string | null): string {
  if (specDocumentPath === null) return NO_SPEC_DOCUMENT_REASON;
  return `the spec document \`${specDocumentPath}\` is not on the pull request's head branch`;
}

function resolveDocumentChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  const onPullRequest = { channel: DecisionChannel.PullRequest, documentPath: null, fallbackFrom: null, fallbackReason: null };
  if (input.preferredDocument === PreferenceValue.Pr) return onPullRequest;
  if (input.specDocumentPath !== null && input.isSpecDocumentAtHead) {
    return { channel: DecisionChannel.SpecDocument, documentPath: input.specDocumentPath, fallbackFrom: null, fallbackReason: null };
  }
  // Under `auto` the pull request is a first-class pick, not a fallback; only a pinned `spec` notes it.
  if (input.preferredDocument !== PreferenceValue.Spec) return onPullRequest;
  return {
    ...onPullRequest,
    fallbackFrom: DecisionChannel.SpecDocument,
    fallbackReason: specUnavailableReason(input.specDocumentPath),
  };
}

/**
 * Where a decision goes. `chat` asks in chat when someone can answer there, else falls back to the document. The
 * document is the spec when the slot records one that exists at the PR head (under `auto` or `spec`), else the pull
 * request, a fallback noted only under `spec`.
 *
 * Output shape: `{ channel: "spec", documentPath: "docs/specs/x.md", fallbackFrom: "chat", fallbackReason: "no one can answer in chat during this run" }`
 */
export function resolveDecisionChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  if (input.preferredChannel === PreferenceValue.Chat && input.isChatReachable) {
    return { channel: DecisionChannel.Chat, documentPath: null, fallbackFrom: null, fallbackReason: null };
  }
  const documentChannel = resolveDocumentChannel(input);
  if (input.preferredChannel !== PreferenceValue.Chat) return documentChannel;
  const reasons = [CHAT_UNREACHABLE_REASON, documentChannel.fallbackReason].filter((reason): reason is string => reason !== null);
  return { ...documentChannel, fallbackFrom: DecisionChannel.Chat, fallbackReason: reasons.join(FALLBACK_REASON_JOINER) };
}
