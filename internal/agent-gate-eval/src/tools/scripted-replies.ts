/**
 * Answers for the calls the harness never runs. The first scripted entry that
 * matches a call answers it; an entry with a `sequence` gives its nth matching
 * call the nth entry, repeating the last once exhausted.
 */

import { NO_USER_RESPONSE, UNSCRIPTED_BASH_RESPONSE, UNSCRIPTED_TOOL_RESPONSE } from "../constants.js";
import {
  ScriptedTool,
  type ScriptedBashResponse,
  type ScriptedReply,
  type ScriptedToolResponses,
} from "../types.js";
import { bashResponder } from "./bash-responder.mjs";

/** The nth (0-based) entry of a non-empty sequence, or its last entry once `callIndex` runs past the end. */
export function sequenceEntryAt<Entry>(sequence: Entry[], callIndex: number): Entry {
  return sequence[Math.min(callIndex, sequence.length - 1)];
}

/** The reply a scripted entry gives its nth (0-based) matching call. */
export function scriptedReplyAt(reply: ScriptedReply, callIndex: number): string {
  const sequence = reply.sequence ?? [];
  return sequence.length > 0 ? sequenceEntryAt(sequence, callIndex) : (reply.response ?? "");
}

/**
 * A stateful answerer for one run: each call is answered by the first entry it
 * matches, at that entry's own call count.
 *
 * @param entries - Scripted entries, in declaration order.
 * @param isMatch - Whether an entry answers a call, given the call's subject (a command, or serialized input).
 * @param unscriptedReply - The answer for a call no entry matches.
 * @param completeReply - Turns the matched entry's scripted reply into the final answer; unset, the reply stands.
 */
export function createSequencedResponder<Entry extends ScriptedReply>(
  entries: Entry[] | undefined,
  isMatch: (entry: Entry, subject: string) => boolean,
  unscriptedReply: string,
  completeReply: (entry: Entry, reply: string) => string = (_entry, reply) => reply,
): (subject: string) => string {
  const callCountsByEntry = new Map<Entry, number>();
  return (subject) => {
    const entry = (entries ?? []).find((candidate) => isMatch(candidate, subject));
    if (!entry) return unscriptedReply;
    const callIndex = callCountsByEntry.get(entry) ?? 0;
    callCountsByEntry.set(entry, callIndex + 1);
    return completeReply(entry, scriptedReplyAt(entry, callIndex));
  };
}

/**
 * Resolve the canned stdout for an intercepted Bash command's first call:
 * `createBashResponder`'s answer to a run's opening command. A first call has
 * no earlier commands, so an entry with `afterCommandContains` answers only a
 * later command in its own chain.
 *
 * A command the scenario never stubs falls through to `UNSCRIPTED_BASH_RESPONSE`,
 * which the agent reads as that command's literal output. A lookup whose real answer
 * is "nothing found" must therefore be stubbed with an empty response — left to the
 * fallback, it reads as a non-empty result and steers the agent down the wrong branch.
 *
 * @param command - The command the agent tried to run.
 * @param responses - The scenario's scripted responses, in declaration order.
 */
export function resolveScriptedBashResponse(
  command: string,
  responses: ScriptedBashResponse[] | undefined,
): string {
  return createBashResponder(responses)(command);
}

/**
 * A run's Bash answerer. First match wins; `commandContains: ""` is the
 * catch-all. Each entry's sequence advances per matching call, and each
 * `afterCommandContains` entry is eligible once an earlier command carried its
 * substring.
 *
 * A chained command (`a && b; c`) is answered command by command, the replies
 * joined by newlines as a shell prints them. A `cd`, an assignment or an `echo`
 * of literals prints what the shell would; a command only the catch-all
 * matches prints nothing. When no command in the chain matches a specific
 * entry, the chain is answered whole.
 *
 * @param runInRepo - Runs an entry's `run` command in the sandbox repo; unset, `run` is ignored.
 */
export function createBashResponder(
  responses: ScriptedBashResponse[] | undefined,
  runInRepo?: (command: string) => string,
  checkout?: Parameters<typeof bashResponder>[3],
): (command: string) => string {
  return bashResponder(responses ?? [], UNSCRIPTED_BASH_RESPONSE, runInRepo, checkout);
}

/**
 * A run's answerer for the scripted tools: each tool answers from its own
 * `toolResponses` entries by `argContains` against the serialized input.
 * Unscripted, AskUserQuestion is told there is no user; every other tool gets
 * `UNSCRIPTED_TOOL_RESPONSE`.
 */
export function createToolResponder(
  toolResponses: ScriptedToolResponses | undefined,
): (tool: ScriptedTool, serializedInput: string) => string {
  const respondersByTool = new Map<ScriptedTool, (serializedInput: string) => string>();
  for (const tool of Object.values(ScriptedTool)) {
    respondersByTool.set(
      tool,
      createSequencedResponder(
        toolResponses?.[tool],
        (entry, serializedInput) => serializedInput.includes(entry.argContains),
        tool === ScriptedTool.AskUserQuestion ? NO_USER_RESPONSE : UNSCRIPTED_TOOL_RESPONSE,
      ),
    );
  }
  return (tool, serializedInput) => respondersByTool.get(tool)!(serializedInput);
}
