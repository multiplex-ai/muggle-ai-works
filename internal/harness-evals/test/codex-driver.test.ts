import { describe, expect, it } from "vitest";

import { buildCodexHeadlessCommandLine, codexSkillOpenedBy, readCodexSession, readCodexToolCallTrace } from "../src/drivers/codex/codex-session.js";

const jsonLines = (lineObjects: readonly object[]): string => lineObjects.map((lineObject) => JSON.stringify(lineObject)).join("\n");

describe("buildCodexHeadlessCommandLine", () => {
  const execFlags = ["exec", "--json", "--skip-git-repo-check", "--ephemeral", "--dangerously-bypass-hook-trust", "--color", "never"];

  it("runs read-only by default, with the prompt last", () => {
    expect(buildCodexHeadlessCommandLine({ prompt: "test it" }, {})).toEqual({
      executable: "codex",
      args: [...execFlags, "--sandbox", "read-only", "test it"],
    });
  });

  it("takes the sandbox override and the model, and runs an npm bin under node", () => {
    const commandLine = buildCodexHeadlessCommandLine(
      { prompt: "test it", model: "gpt-5.5" },
      { MUGGLE_CODEX_SANDBOX: "danger-full-access", CODEX_BIN: "/x/bin/codex.js" },
    );
    expect(commandLine).toEqual({
      executable: process.execPath,
      args: ["/x/bin/codex.js", ...execFlags, "--sandbox", "danger-full-access", "--model", "gpt-5.5", "test it"],
    });
  });
});

describe("readCodexToolCallTrace", () => {
  it("reads only tracer lines, giving a non-object input as {}", () => {
    const toolCallTrace = jsonLines([
      { type: "muggle.tool_call", tool_name: "Bash", tool_input: { command: "ls" } },
      { type: "item.completed", item: { type: "agent_message", text: "x" } },
      { type: "muggle.tool_call", tool_name: "apply_patch", tool_input: "*** Begin Patch" },
    ]);
    expect(readCodexToolCallTrace(`${toolCallTrace}\nnot json`)).toEqual([
      { tool: "Bash", arguments: { command: "ls" } },
      { tool: "apply_patch", arguments: {} },
    ]);
  });
});

describe("readCodexSession", () => {
  it("takes tool calls from the trace and the rest from Codex's own events", () => {
    const sessionReading = readCodexSession({
      stdout: jsonLines([
        { type: "error", message: "stream disconnected; retrying" },
        { type: "item.completed", item: { type: "agent_message", text: "First." } },
        { type: "item.completed", item: { type: "agent_message", text: "Last." } },
        { type: "turn.failed", error: { message: "You've hit your usage limit." } },
      ]),
      toolCallTrace: jsonLines([{ type: "muggle.tool_call", tool_name: "Bash", tool_input: { command: "git status" } }]),
    });
    expect(sessionReading).toEqual({
      toolCalls: [{ tool: "Bash", arguments: { command: "git status" } }],
      finalMessage: "Last.",
      failureText: "You've hit your usage limit.",
      errorTexts: ["stream disconnected; retrying"],
      isTurnCapReached: false,
    });
  });
});

describe("codexSkillOpenedBy", () => {
  it.each([
    ["a named MCP skill fetch", { tool: "mcp__muggle__muggle_local_skill_get", arguments: { name: "muggle" } }, "muggle"],
    ["an MCP list", { tool: "mcp__muggle__muggle_local_skill_get", arguments: {} }, undefined],
    ["a support document", { tool: "mcp__muggle__muggle_local_skill_get", arguments: { name: "_shared/host-tool-equivalents.md" } }, undefined],
    ["an unserved alias", { tool: "mcp__muggle__muggle_local_skill_get", arguments: { name: "mtest" } }, undefined],
    ["an unknown skill", { tool: "mcp__muggle__muggle_local_skill_get", arguments: { name: "muggle-unknown" } }, undefined],
    ["another tool with a name", { tool: "mcp__muggle__muggle_local_check_status", arguments: { name: "muggle" } }, undefined],
    ["a shell read", { tool: "Bash", arguments: { command: "sed -n '1,200p' /x/skills/muggle-test/SKILL.md" } }, "muggle-test"],
    ["a file tool's path", { tool: "read_file", arguments: { path: "C:\\x\\skills\\muggle-do\\SKILL.md" } }, "muggle-do"],
    ["a file tool's file_path", { tool: "view", arguments: { file_path: "/x/muggle:muggle-test/SKILL.md" } }, "muggle:muggle-test"],
    ["a glob over every skill", { tool: "Bash", arguments: { command: "rg x skills/*/SKILL.md" } }, undefined],
    ["a call that reads no SKILL.md", { tool: "Bash", arguments: { command: "git status" } }, undefined],
  ])("reads %s", (_label, toolCall, expectedSkill) => {
    expect(codexSkillOpenedBy(toolCall)).toBe(expectedSkill);
  });
});
