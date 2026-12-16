import { describe, expect, it } from "vitest";

import {
  buildClaudeCodeHeadlessCommandLine,
  claudeCodeSkillOpenedBy,
  readClaudeCodeSession,
} from "../src/drivers/claude-code/claude-code-session.js";

const streamLines = (streamEvents: readonly object[]): string => streamEvents.map((streamEvent) => JSON.stringify(streamEvent)).join("\n");

describe("buildClaudeCodeHeadlessCommandLine", () => {
  it("runs the prompt headless with stream-json output", () => {
    expect(buildClaudeCodeHeadlessCommandLine({ prompt: "test my changes" })).toEqual({
      executable: "claude",
      args: ["-p", "test my changes", "--output-format", "stream-json", "--verbose"],
    });
  });

  it("caps the turns and names the model when asked", () => {
    expect(buildClaudeCodeHeadlessCommandLine({ prompt: "q", maxTurns: 2, model: "claude-sonnet-5-5" }).args).toEqual([
      "-p", "q", "--output-format", "stream-json", "--verbose", "--max-turns", "2", "--model", "claude-sonnet-5-5",
    ]);
  });
});

describe("readClaudeCodeSession", () => {
  it("reads tool calls in order and the last text block as the final message", () => {
    const sessionReading = readClaudeCodeSession({
      stdout: [
        streamLines([
          { type: "system", subtype: "init" },
          { type: "assistant", message: { content: [{ type: "text", text: "Looking." }, { type: "tool_use", name: "Bash", input: { command: "git status" } }] } },
          { type: "user", message: "tool result as a plain string" },
          { type: "assistant", message: { content: [{ type: "tool_use", name: "Skill", input: { skill: "muggle:muggle-test" } }, { type: "text", text: "" }] } },
          { type: "assistant", message: { content: [{ type: "text", text: "Opening the test skill." }] } },
          { type: "result", subtype: "success", is_error: false },
        ]),
        "not json",
      ].join("\n"),
      toolCallTrace: "",
    });
    expect(sessionReading.toolCalls).toEqual([
      { tool: "Bash", arguments: { command: "git status" } },
      { tool: "Skill", arguments: { skill: "muggle:muggle-test" } },
    ]);
    expect(sessionReading.finalMessage).toBe("Opening the test skill.");
    expect(sessionReading.failureText).toBe("");
    expect(sessionReading.isTurnCapReached).toBe(false);
  });

  it("keeps an error result's line whole as the failure, and notices a spent turn cap", () => {
    const errorResult = { type: "result", subtype: "error_max_turns", is_error: true };
    const sessionReading = readClaudeCodeSession({ stdout: streamLines([errorResult]), toolCallTrace: "" });
    expect(sessionReading.failureText).toBe(JSON.stringify(errorResult));
    expect(sessionReading.isTurnCapReached).toBe(true);
    expect(sessionReading.errorTexts).toEqual([]);
  });
});

describe("claudeCodeSkillOpenedBy", () => {
  it.each([
    ["the Skill tool", { tool: "Skill", arguments: { skill: "muggle:muggle-test" } }, "muggle:muggle-test"],
    ["the Skill tool with no skill", { tool: "Skill", arguments: { skill: "" } }, undefined],
    ["a SKILL.md read", { tool: "Read", arguments: { file_path: "/home/u/.claude/plugins/muggle/skills/muggle-do/SKILL.md" } }, "muggle-do"],
    ["a Windows SKILL.md read", { tool: "Read", arguments: { file_path: "C:\\p\\skills\\muggle-test\\SKILL.md" } }, "muggle-test"],
    ["another file read", { tool: "Read", arguments: { file_path: "/repo/README.md" } }, undefined],
    ["a shell read of a SKILL.md", { tool: "Bash", arguments: { command: "cat /p/skills/muggle-test/SKILL.md" } }, undefined],
  ])("reads %s", (_label, toolCall, expectedSkill) => {
    expect(claudeCodeSkillOpenedBy(toolCall)).toBe(expectedSkill);
  });
});
