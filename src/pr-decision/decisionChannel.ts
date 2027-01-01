import { PreferenceValue } from "../../packages/mcps/src/shared/preferences-types.js";
import {
  CHAT_UNREACHABLE_REASON,
  FALLBACK_REASON_JOINER,
  NO_SPEC_DOCUMENT_REASON,
  NO_TICKET_REASON,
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

function resolveTicketChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  const { ticketIssue } = input;
  if (ticketIssue !== null && !("failure" in ticketIssue)) {
    return { channel: DecisionChannel.Ticket, documentPath: null, fallbackFrom: null, fallbackReason: null };
  }
  return {
    channel: DecisionChannel.PullRequest,
    documentPath: null,
    fallbackFrom: DecisionChannel.Ticket,
    fallbackReason: ticketIssue === null ? NO_TICKET_REASON : ticketIssue.failure,
  };
}

function resolveDocumentChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  const onPullRequest = { channel: DecisionChannel.PullRequest, documentPath: null, fallbackFrom: null, fallbackReason: null };
  if (input.preferredDocument === PreferenceValue.Pr) return onPullRequest;
  if (input.preferredDocument === PreferenceValue.Ticket) return resolveTicketChannel(input);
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

/**
 * Where a decision goes. `chat` asks in chat when someone can answer there, else falls back to the document. The
 * document is the spec when the slot records one that exists at the PR head (under `auto` or `spec`), else the pull
 * request: a fallback noted whenever the slot recorded a spec document, and under `spec` also when it recorded none.
 * Under `ticket` it is the Linear issue the slot records when Linear gave it, else the pull request, noted with why.
 *
 * Output shape: `{ channel: "spec", documentPath: "docs/specs/x.md", fallbackFrom: "chat", fallbackReason: "no one can answer in chat during this run" }`
 */
export function resolveDecisionChannel(input: DecisionChannelInput): ResolvedDecisionChannel {
  if (input.preferredChannel === PreferenceValue.Chat && input.isChatReachable) {
    return { channel: DecisionChannel.Chat, documentPath: null, fallbackFrom: null, fallbackReason: null };
  }
  const documentChannel = resolveDocumentChannel(input);
  if (input.preferredChannel !== PreferenceValue.Chat) return documentChannel;
  return {
    ...documentChannel,
    fallbackFrom: DecisionChannel.Chat,
    fallbackReason: joinFallbackReasons([CHAT_UNREACHABLE_REASON, documentChannel.fallbackReason]),
  };
}
