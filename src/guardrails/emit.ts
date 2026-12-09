import { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import {
  MERGED_GATE_OUTPUT_SEPARATOR,
  PERMISSION_ALLOW_BEHAVIOR,
  PERMISSION_REQUEST_EVENT_NAME,
} from "./constants.js";
import type { GuardrailHookOutput } from "./types.js";

// Codex parses Claude Code's hook output schema, so it shares every Claude shape
// below; it is a host of its own only where the wording or the evidence differs.

export function envelope(eventName: string, context: string, host: HostId): string {
  if (!context) return "{}";
  if (host === HostId.Cursor) return JSON.stringify({ additional_context: context });
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: eventName, additionalContext: context },
  });
}

// Stop hook: refuse to end the turn. Claude honours `decision: "block"` and feeds
// `reason` back to the model as the instruction to keep going. Cursor has no block
// primitive, so it degrades to an advisory the model can still ignore.
export function blockStop(reason: string, host: HostId): string {
  if (!reason) return "{}";
  if (host === HostId.Cursor) return JSON.stringify({ additional_context: reason });
  return JSON.stringify({ decision: "block", reason: reason });
}

// PreToolUse hook: refuse a tool call before it runs. Claude honours
// `permissionDecision: "deny"`; cursor degrades to an advisory.
export function denyTool(reason: string, host: HostId): string {
  if (!reason) return "{}";
  if (host === HostId.Cursor) return JSON.stringify({ additional_context: reason });
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  });
}

/** PermissionRequest hook: answer the host's permission prompt with allow. Cursor has no such prompt to answer. */
export function allowPermission(host: HostId): string {
  if (host === HostId.Cursor) return "{}";
  return JSON.stringify({
    hookSpecificOutput: { hookEventName: PERMISSION_REQUEST_EVENT_NAME, decision: { behavior: PERMISSION_ALLOW_BEHAVIOR } },
  });
}

/**
 * Folds the responses of every gate that fired on one event into the single response one hook
 * command returns, matching how the harness combined them when each gate was its own hook: any
 * PreToolUse deny wins, then any Stop block, then a PermissionRequest allow, otherwise context is concatenated.
 *
 * Output shape: `{"decision":"block","reason":"<gate A reason>\n\n<gate B reason>"}`
 */
export function mergeHookOutputs(gateOutputs: string[], host: HostId): string {
  const parsedOutputs = gateOutputs.flatMap((gateOutput): GuardrailHookOutput[] => {
    try {
      return [JSON.parse(gateOutput) as GuardrailHookOutput];
    } catch {
      return [];
    }
  });
  const denyReasons = parsedOutputs
    .filter((parsed) => parsed.hookSpecificOutput?.permissionDecision === "deny")
    .map((parsed) => parsed.hookSpecificOutput?.permissionDecisionReason ?? "")
    .filter(Boolean);
  if (denyReasons.length > 0) return denyTool(denyReasons.join(MERGED_GATE_OUTPUT_SEPARATOR), host);
  const blockReasons = parsedOutputs
    .filter((parsed) => parsed.decision === "block")
    .map((parsed) => parsed.reason ?? "")
    .filter(Boolean);
  if (blockReasons.length > 0) return blockStop(blockReasons.join(MERGED_GATE_OUTPUT_SEPARATOR), host);
  if (parsedOutputs.some((parsed) => parsed.hookSpecificOutput?.decision?.behavior === PERMISSION_ALLOW_BEHAVIOR)) {
    return allowPermission(host);
  }
  const contexts = parsedOutputs
    .map((parsed) => parsed.hookSpecificOutput?.additionalContext ?? parsed.additional_context ?? "")
    .filter(Boolean);
  if (contexts.length === 0) return "{}";
  const hookEventName = parsedOutputs.find((parsed) => parsed.hookSpecificOutput?.hookEventName)
    ?.hookSpecificOutput?.hookEventName;
  return envelope(hookEventName ?? "", contexts.join(MERGED_GATE_OUTPUT_SEPARATOR), host);
}
