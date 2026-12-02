import { LOOP_REPLY_MARKER } from "../guardrails/constants.js";
import { DECISION_POSTING_COMMAND, POST_SIGNATURE_PREFIX, POST_SIGNATURE_REPOSITORY_URL } from "./constants.js";

/**
 * A body signed the way `plugin/scripts/sign-body.sh --mode loop` signs it: the loop marker, then the signature line.
 * The marker is what keeps the watcher from reading its own post as human feedback.
 */
export function signLoopBody(body: string, postingCommand: string = DECISION_POSTING_COMMAND): string {
  const signatureLine = `${POST_SIGNATURE_PREFIX}\`${postingCommand}\` · [Muggle Works](${POST_SIGNATURE_REPOSITORY_URL})_`;
  return `${body.trimEnd()}\n\n${LOOP_REPLY_MARKER}\n${signatureLine}\n`;
}

/** Whether a comment body carries the muggle post signature or the loop marker. */
export function isMuggleSignedBody(body: string): boolean {
  return body.includes(LOOP_REPLY_MARKER) || body.includes(POST_SIGNATURE_PREFIX);
}
