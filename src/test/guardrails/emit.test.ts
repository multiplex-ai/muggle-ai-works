import { describe, it, expect } from "vitest";
import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { allowPermission, envelope, blockStop, denyTool, mergeHookOutputs } from "../../guardrails/emit";

describe("allowPermission", () => {
  it("emits a Claude PermissionRequest allow", () => {
    const out = JSON.parse(allowPermission(HostId.ClaudeCode));
    expect(out.hookSpecificOutput).toEqual({ hookEventName: "PermissionRequest", decision: { behavior: "allow" } });
  });

  it("answers nothing on Cursor, which has no permission prompt to answer", () => {
    expect(allowPermission(HostId.Cursor)).toBe("{}");
  });

  it("survives the merge of a run's gate outputs", () => {
    const merged = mergeHookOutputs(["{}", allowPermission(HostId.ClaudeCode)], HostId.ClaudeCode);
    expect(merged).toBe(allowPermission(HostId.ClaudeCode));
  });
});

describe("envelope", () => {
  it("wraps context as Claude hookSpecificOutput", () => {
    const out = JSON.parse(envelope("PostToolUse", 'hello "world"\nline2', HostId.ClaudeCode));
    expect(out.hookSpecificOutput.hookEventName).toBe("PostToolUse");
    expect(out.hookSpecificOutput.additionalContext).toBe('hello "world"\nline2');
  });

  it("wraps context as Cursor additional_context", () => {
    const out = JSON.parse(envelope("PostToolUse", "x", HostId.Cursor));
    expect(out.additional_context).toBe("x");
  });

  it("emits an empty object when context is empty", () => {
    expect(envelope("PostToolUse", "", HostId.ClaudeCode)).toBe("{}");
  });
});

describe("blockStop", () => {
  it("emits a Claude Stop block decision", () => {
    const out = JSON.parse(blockStop("run E2E first", HostId.ClaudeCode));
    expect(out.decision).toBe("block");
    expect(out.reason).toBe("run E2E first");
  });
  it("degrades to a Cursor advisory (no block primitive)", () => {
    const out = JSON.parse(blockStop("run E2E first", HostId.Cursor));
    expect(out.decision).toBeUndefined();
    expect(out.additional_context).toBe("run E2E first");
  });
  it("emits an empty object when reason is empty", () => {
    expect(blockStop("", HostId.ClaudeCode)).toBe("{}");
  });
});

describe("denyTool", () => {
  it("emits a Claude PreToolUse deny", () => {
    const out = JSON.parse(denyTool("use the CLI", HostId.ClaudeCode));
    expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(out.hookSpecificOutput.permissionDecisionReason).toBe("use the CLI");
  });
  it("degrades to a Cursor advisory", () => {
    const out = JSON.parse(denyTool("use the CLI", HostId.Cursor));
    expect(out.additional_context).toBe("use the CLI");
  });
  it("emits an empty object when reason is empty", () => {
    expect(denyTool("", HostId.ClaudeCode)).toBe("{}");
  });
});
