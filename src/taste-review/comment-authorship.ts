/**
 * The deterministic part of keeping only the user's own words: whose account posted a comment, whether it
 * carries an agent's mark, and which of its lines the user wrote.
 */

import { AGENT_MARK_PATTERNS, BOT_LOGIN_PATTERN, FENCED_BLOCK_PATTERN, QUOTE_LINE_PATTERN } from "./constants.js";
import type { ProviderComment, ReviewerIdentity } from "./types.js";

/**
 * A comment's lines split into the quoted ones, which are somebody else's, and the rest. A line that
 * continues a quote without its `>` counts as quoted.
 */
export function splitQuotedLines(body: string): { quotedText: string; unquotedText: string } {
  const quotedLines: string[] = [];
  const unquotedLines: string[] = [];
  let isInQuote = false;
  for (const line of body.replace(/\r\n/g, "\n").split("\n")) {
    isInQuote = QUOTE_LINE_PATTERN.test(line) || (isInQuote && line.trim() !== "");
    (isInQuote ? quotedLines : unquotedLines).push(line);
  }
  return { quotedText: quotedLines.join("\n").trim(), unquotedText: unquotedLines.join("\n").trim() };
}

/** The comment without quoted lines and code blocks, neither of which is the user's own words. */
export function ownWordsOf(body: string): string {
  return splitQuotedLines(body).unquotedText.replace(FENCED_BLOCK_PATTERN, "").trim();
}

/**
 * Whether the reviewer's own account typed this comment, as far as can be told without a model: not a bot,
 * not posted through an app, and carrying no agent or tool mark outside its quoted lines.
 */
export function isUnmarkedOwnComment(comment: ProviderComment, reviewer: ReviewerIdentity): boolean {
  if (reviewer.isBot || comment.isBotAuthor || comment.isPostedByApp) return false;
  if (BOT_LOGIN_PATTERN.test(comment.authorLogin)) return false;
  if (comment.authorLogin.toLowerCase() !== reviewer.login.toLowerCase()) return false;
  const { unquotedText } = splitQuotedLines(comment.body);
  return !AGENT_MARK_PATTERNS.some((agentMark) => agentMark.test(unquotedText));
}
