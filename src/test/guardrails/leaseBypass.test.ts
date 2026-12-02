import { describe, expect, it } from "vitest";

import { evaluateLeaseBypass } from "../../guardrails/leaseBypass";
import { LeaseBypassKind, type HookInput, type ToolInput } from "../../guardrails/types";

const TRACKING_FILE =
  "C:\\Users\\dev\\.muggle-ai\\prepare\\running\\C--Users-dev-Github-app-.claude-worktrees-feat.json";

// The prompt-service entry the 2026-12-01 bypass edited, before it was flagged.
const launchedEntry = {
  name: "muggle-ai-prompt-service",
  dir: "C:\\Users\\dev\\Github\\app\\.claude\\worktrees\\feat",
  command: "node node_modules\\tsx\\dist\\cli.mjs src/index.ts",
  port: 5050,
  pid: 48640,
  listenerPid: 8984,
  headSha: "0f445931782e542efae05530de67fa455f94bfe1",
  startedAt: "2026-12-01T23:13:06Z",
  log: "C:\\Users\\dev\\.muggle-ai\\prepare\\logs\\feat\\muggle-ai-prompt-service.log",
  external: false,
};

function trackingText(services: object[]): string {
  return JSON.stringify({ source: "C:\\Users\\dev\\Github\\app\\.claude\\worktrees\\feat", services: services }, null, 2);
}

const currentText = trackingText([launchedEntry]);
const readCurrent = (): string => currentText;

function call(toolName: string, toolInput: ToolInput): HookInput {
  return { tool_name: toolName, tool_input: toolInput };
}

describe("evaluateLeaseBypass — file writes", () => {
  it("denies the Edit that flagged a prepare-launched service external, as on 2026-12-01", () => {
    const verdict = evaluateLeaseBypass(
      call("Edit", { file_path: TRACKING_FILE, old_string: '"external": false', new_string: '"external": true' }),
      readCurrent,
    );

    expect(verdict.deny).toBe(true);
    expect(verdict.kind).toBe(LeaseBypassKind.ExternalOnLaunchedService);
    expect(verdict.reason).toContain("muggle stack release");
  });

  it("denies a Write that rewrites the file with a launched service external", () => {
    const content = trackingText([{ ...launchedEntry, external: true }]);

    expect(evaluateLeaseBypass(call("Write", { file_path: TRACKING_FILE, content: content }), readCurrent).deny).toBe(true);
  });

  it("denies a MultiEdit that moves a running service's startedAt later", () => {
    const verdict = evaluateLeaseBypass(
      call("MultiEdit", {
        file_path: TRACKING_FILE,
        edits: [{ old_string: "2026-12-01T23:13:06Z", new_string: "2026-12-01T23:40:00Z" }],
      }),
      readCurrent,
    );

    expect(verdict).toMatchObject({ deny: true, kind: LeaseBypassKind.StartedAtMovedForward });
  });

  it("lets prepare record a restart: a new pid with a new startedAt", () => {
    const restarted = trackingText([{ ...launchedEntry, pid: 51000, startedAt: "2026-12-01T23:40:00Z" }]);

    expect(evaluateLeaseBypass(call("Write", { file_path: TRACKING_FILE, content: restarted }), readCurrent)).toEqual({
      deny: false,
    });
  });

  it("lets prepare record a service the user started by hand as external", () => {
    const handStarted = { name: "api", dir: "C:\\api", port: 8080, pid: 7000, headSha: "a".repeat(40), external: true };
    const content = trackingText([launchedEntry, handStarted]);

    expect(evaluateLeaseBypass(call("Write", { file_path: TRACKING_FILE, content: content }), readCurrent).deny).toBe(false);
  });

  it("lets prepare write a fresh tracking file", () => {
    expect(
      evaluateLeaseBypass(call("Write", { file_path: TRACKING_FILE, content: currentText }), () => null),
    ).toEqual({ deny: false });
  });

  it("ignores files outside the tracking directory", () => {
    const verdict = evaluateLeaseBypass(
      call("Edit", { file_path: "C:\\repo\\fixtures\\running.json", old_string: "false", new_string: '"external": true' }),
      readCurrent,
    );

    expect(verdict).toEqual({ deny: false });
  });

  it("judges an edit that leaves the file unparseable on the text it adds", () => {
    const verdict = evaluateLeaseBypass(
      call("Edit", { file_path: TRACKING_FILE, old_string: '"external": false\n', new_string: '"external": true,,' }),
      readCurrent,
    );

    expect(verdict.deny).toBe(true);
  });
});

describe("evaluateLeaseBypass — shell commands", () => {
  it.each([
    [
      "PowerShell",
      'foreach ($k in $keys) { $p = "$HOME\\.muggle-ai\\prepare\\running\\$k.json"; $j = Get-Content $p -Raw | ConvertFrom-Json; foreach ($s in $j.services) { $s.external = $true }; $j | ConvertTo-Json -Depth 10 | Set-Content $p }',
    ],
    ["Bash", "jq '.services[].external = true' ~/.muggle-ai/prepare/running/feat.json > /tmp/t && mv /tmp/t ~/.muggle-ai/prepare/running/feat.json"],
    ["Bash", "sed -i 's/\"external\": false/\"external\": true/' ~/.muggle-ai/prepare/running/feat.json"],
  ])("denies %s setting external true in the tracking directory", (toolName, command) => {
    expect(evaluateLeaseBypass(call(toolName, { command: command }))).toMatchObject({
      deny: true,
      kind: LeaseBypassKind.ShellTrackingRewrite,
    });
  });

  it.each([
    'foreach ($s in $j.services) { $s.external = $false }; $j | ConvertTo-Json -Depth 10 | Set-Content "$HOME\\.muggle-ai\\prepare\\running\\feat.json"',
    'Get-Content "$HOME\\.muggle-ai\\prepare\\running\\feat.json"',
    "muggle stack release --cwd C:\\Users\\dev\\Github\\app",
    "kubectl patch deploy web -p '{\"external\": true}'",
  ])("lets through %s", (command) => {
    expect(evaluateLeaseBypass(call("PowerShell", { command: command }))).toEqual({ deny: false });
  });
});
