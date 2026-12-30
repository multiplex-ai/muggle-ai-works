import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import {
  CHAT_UNREACHABLE_REASON,
  FALLBACK_REASON_JOINER,
  NO_RESOLVED_PROJECT_REASON,
  NO_SPEC_DOCUMENT_REASON,
  SPEC_DOCUMENT_OUTSIDE_REPO_REASON,
} from "./constants.js";
import { isRepoRelativePath } from "./decisionDocumentStore.js";
import { DecisionChannel, type DecisionChannelInput, type ResolvedDecisionChannel } from "./types.js";

/** The reasons that applied, in order, joined into one: `<reason>, and <reason>`. */
export function joinFallbackReasons(reasons: (string | null)[]): string {
  return reasons.filter((reason): reason is string => reason !== null).join(FALLBACK_REASON_JOINER);
}

function specUnavailableReason(specDocumentPath: string | null): string {
  if (specDocumentPath === null) return NO_SPEC_DOCUMENT_REASON;
  if (!isRepoRelativePath(specDocumentPath)) return SPEC_DOCUMENT_OUTSIDE_REPO_REASON;
  return `the spec document \`${specDocumentPath}\` is not on the pull request's head branch`;
}

function resolveDocumentChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  const onPullRequest = { channel: DecisionChannel.PullRequest, documentPath: null, fallbackFrom: null, fallbackReason: null };
  if (input.preferredDocument === PreferenceValue.Pr) return onPullRequest;
  if (input.specDocumentPath !== null && input.isSpecDocumentAtHead) {
    return { channel: DecisionChannel.SpecDocument, documentPath: input.specDocumentPath, fallbackFrom: null, fallbackReason: null };
  }
  // Under `auto` a slot that records no spec document picks the pull request outright; a recorded one it could not
  // use is a fallback, noted under `auto` as under `spec`.
  if (input.preferredDocument !== PreferenceValue.Spec && input.specDocumentPath === null) return onPullRequest;
  return {
    ...onPullRequest,
    fallbackFrom: DecisionChannel.SpecDocument,
    fallbackReason: specUnavailableReason(input.specDocumentPath),
  };
}

function fallBackToDocument(
  input: DecisionChannelInput,
  fallbackFrom: DecisionChannel,
  unavailableReason: string,
): ResolvedDecisionChannel {
  const documentChannel = resolveDocumentChannel(input);
  return {
    ...documentChannel,
    fallbackFrom: fallbackFrom,
    fallbackReason: joinFallbackReasons([unavailableReason, documentChannel.fallbackReason]),
  };
}

/**
 * Where a decision meant for Slack goes when Slack cannot take it: the document, noted as a fallback from `im` with
 * the reason Slack could not be used, then the document's own fallback reason when it fell back too.
 *
 * Output shape: `{ channel: "pr", documentPath: null, fallbackFrom: "im", fallbackReason: "the project has no Slack connection" }`
 */
export function fallBackFromIm(input: DecisionChannelInput, imUnavailableReason: string): ResolvedDecisionChannel {
  return fallBackToDocument(input, DecisionChannel.Im, imUnavailableReason);
}

/**
 * Where a decision goes. `chat` asks in chat when someone can answer there, else falls back to the document. `im`
 * posts to the Slack channel of the one Muggle Test project the slot resolves, else falls back to the document. The
 * document is the spec when the slot records one that exists at the PR head (under `auto` or `spec`), else the pull
 * request: a fallback noted whenever the slot recorded a spec document, and under `spec` also when it recorded none.
 *
 * Output shape: `{ channel: "spec", documentPath: "docs/specs/x.md", fallbackFrom: "chat", fallbackReason: "no one can answer in chat during this run" }`
 */
export function resolveDecisionChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  if (input.preferredChannel === PreferenceValue.Chat) {
    return input.isChatReachable
      ? { channel: DecisionChannel.Chat, documentPath: null, fallbackFrom: null, fallbackReason: null }
      : fallBackToDocument(input, DecisionChannel.Chat, CHAT_UNREACHABLE_REASON);
  }
  if (input.preferredChannel === PreferenceValue.Im) {
    return input.projectId === null
      ? fallBackFromIm(input, NO_RESOLVED_PROJECT_REASON)
      : { channel: DecisionChannel.Im, documentPath: null, fallbackFrom: null, fallbackReason: null };
  }
  return resolveDocumentChannel(input);
}
