import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import type { IHarnessHeadlessSession, IHarnessToolCall, IHeadlessSessionReading } from "../src/drivers/types.js";
import { runHeadlessSession } from "../src/harness-run/headless-session-run.js";
import { parseHeadlessRunArguments } from "../src/harness-run/run-arguments.js";
import { buildSessionEvents, hasReachedStopPoint } from "../src/harness-run/session-events.js";
import { HarnessSessionEventType, HarnessSessionOutcome } from "../src/harness-run/types.js";
import type { IHeadlessRunArguments, ISessionEndEvent } from "../src/harness-run/types.js";

const FAKE_HARNESS_PATH = fileURLToPath(new URL("./fixtures/fake-headless-harness.mjs", import.meta.url));

function parseJsonLines (jsonLinesText: string): Array<Record<string, unknown>> {
  return jsonLinesText.split("\n").filter((jsonLine) => jsonLine.trim()).map((jsonLine) => JSON.parse(jsonLine) as Record<string, unknown>);
}

function fakeSkillOpenedBy (toolCall: IHarnessToolCall): string | undefined {
  return /skills\/([^/]+)\/SKILL\.md/.exec(String(toolCall.arguments.command ?? ""))?.[1];
}

/** A driver whose "harness" is the fixture script: stdout lines are `{kind: call|say}`, the trace `{tool, input}`. */
function fakeHeadlessSession (executable: string = process.execPath): IHarnessHeadlessSession {
  return {
    buildCommandLine: (request) => ({ executable: executable, args: [FAKE_HARNESS_PATH, request.prompt] }),
    toolCallTraceEnvVar: "FAKE_TOOL_CALL_TRACE",
    readSession: (sessionOutput): IHeadlessSessionReading => {
      const stdoutLines = parseJsonLines(sessionOutput.stdout);
      return {
        toolCalls: [
          ...stdoutLines.filter((line) => line.kind === "call").map((line) => ({ tool: String(line.tool), arguments: line.input as Record<string, unknown> })),
          ...parseJsonLines(sessionOutput.toolCallTrace).map((line) => ({ tool: String(line.tool), arguments: line.input as Record<string, unknown> })),
        ],
        finalMessage: String(stdoutLines.filter((line) => line.kind === "say").at(-1)?.text ?? ""),
        failureText: "",
        errorTexts: [],
        isTurnCapReached: false,
      };
    },
    skillOpenedBy: fakeSkillOpenedBy,
  };
}

function runArgumentsFor (behavior: string, overrides: Partial<IHeadlessRunArguments> = {}): IHeadlessRunArguments {
  return {
    hostId: HostId.Codex,
    request: { prompt: behavior },
    workingDirectory: process.cwd(),
    timeoutMs: 20_000,
    stopRule: { isStoppedAtSkillOpen: false },
    ...overrides,
  };
}

function sessionEndOf (sessionEvents: readonly { type: string }[]): ISessionEndEvent {
  return sessionEvents.at(-1) as ISessionEndEvent;
}

describe("parseHeadlessRunArguments", () => {
  it("reads every flag", () => {
    expect(parseHeadlessRunArguments([
      "--host", "codex", "--prompt", "test my changes", "--cwd", "/repo", "--model", "gpt-5.5",
      "--max-turns", "2", "--timeout-ms", "9000", "--max-tool-calls", "6", "--stop-at-skill-open",
    ])).toEqual({
      hostId: HostId.Codex,
      request: { prompt: "test my changes", model: "gpt-5.5", maxTurns: 2 },
      workingDirectory: "/repo",
      timeoutMs: 9000,
      stopRule: { isStoppedAtSkillOpen: true, maxToolCalls: 6 },
    });
  });

  it("takes a prompt that starts like a flag, and defaults the timeout and stop rule", () => {
    const runArguments = parseHeadlessRunArguments(["--host", "claude-code", "--prompt", "--help me", "--cwd", "."]);
    expect(runArguments.request).toEqual({ prompt: "--help me" });
    expect(runArguments.timeoutMs).toBe(600_000);
    expect(runArguments.stopRule).toEqual({ isStoppedAtSkillOpen: false });
  });

  it.each([
    ["an unknown flag", ["--host", "codex", "--prompt", "x", "--cwd", ".", "--verbose"], /Unknown argument "--verbose"/],
    ["a harness with no headless driver", ["--host", "cursor", "--prompt", "x", "--cwd", "."], /--host must be one of .*claude-code.*codex/],
    ["a missing working directory", ["--host", "codex", "--prompt", "x"], /Usage: harness-run/],
    ["a bad number", ["--host", "codex", "--prompt", "x", "--cwd", ".", "--max-turns", "two"], /--max-turns takes a positive integer/],
    ["a flag with no value", ["--host", "codex", "--prompt", "x", "--cwd"], /--cwd takes a value/],
  ])("rejects %s", (_label, argv, expectedError) => {
    expect(() => parseHeadlessRunArguments(argv)).toThrow(expectedError);
  });
});

describe("buildSessionEvents", () => {
  it("prints each tool call, the skill it opened right after it, the final message, then the session end", () => {
    const sessionEvents = buildSessionEvents(
      {
        toolCalls: [{ tool: "Bash", arguments: { command: "git status" } }, { tool: "Bash", arguments: { command: "cat skills/muggle-do/SKILL.md" } }],
        finalMessage: "Opening it.",
        failureText: "",
        errorTexts: ["retried"],
        isTurnCapReached: true,
      },
      fakeHeadlessSession(),
      { outcome: HarnessSessionOutcome.Completed, exitCode: 1, stdout: "", stderr: `${"x".repeat(5000)}END`, toolCallTrace: "" },
    );
    expect(sessionEvents.map((sessionEvent) => sessionEvent.type)).toEqual([
      HarnessSessionEventType.ToolCall,
      HarnessSessionEventType.ToolCall,
      HarnessSessionEventType.SkillOpened,
      HarnessSessionEventType.Message,
      HarnessSessionEventType.SessionEnd,
    ]);
    expect(sessionEvents[2]).toEqual({ type: HarnessSessionEventType.SkillOpened, skill: "muggle-do" });
    const sessionEnd = sessionEndOf(sessionEvents);
    expect(sessionEnd).toMatchObject({ outcome: HarnessSessionOutcome.Completed, exitCode: 1, errorTexts: ["retried"], isTurnCapReached: true });
    expect(sessionEnd.stderr).toHaveLength(4000);
    expect(sessionEnd.stderr.endsWith("END")).toBe(true);
  });

  it("reports a launch error as the failure", () => {
    const sessionEvents = buildSessionEvents(
      { toolCalls: [], finalMessage: "", failureText: "", errorTexts: [], isTurnCapReached: false },
      fakeHeadlessSession(),
      { outcome: HarnessSessionOutcome.FailedToStart, exitCode: null, stdout: "", stderr: "", toolCallTrace: "", launchErrorText: "spawn codex ENOENT" },
    );
    expect(sessionEvents).toHaveLength(1);
    expect(sessionEndOf(sessionEvents)).toMatchObject({ outcome: HarnessSessionOutcome.FailedToStart, failureText: "spawn codex ENOENT" });
  });
});

describe("hasReachedStopPoint", () => {
  const twoCalls: IHeadlessSessionReading = {
    toolCalls: [{ tool: "Bash", arguments: { command: "ls" } }, { tool: "Bash", arguments: { command: "pwd" } }],
    finalMessage: "",
    failureText: "",
    errorTexts: [],
    isTurnCapReached: false,
  };

  it.each([
    ["the tool-call cap is spent", { isStoppedAtSkillOpen: false, maxToolCalls: 2 }, twoCalls, true],
    ["the cap is not yet spent", { isStoppedAtSkillOpen: false, maxToolCalls: 3 }, twoCalls, false],
    ["a skill opened under a skill-open rule", { isStoppedAtSkillOpen: true }, { ...twoCalls, toolCalls: [{ tool: "Bash", arguments: { command: "cat skills/a/SKILL.md" } }] }, true],
    ["a skill opened under no skill-open rule", { isStoppedAtSkillOpen: false }, { ...twoCalls, toolCalls: [{ tool: "Bash", arguments: { command: "cat skills/a/SKILL.md" } }] }, false],
  ])("stops when %s: %s", (_label, stopRule, sessionReading, isExpectedToStop) => {
    expect(hasReachedStopPoint(sessionReading, fakeHeadlessSession(), stopRule)).toBe(isExpectedToStop);
  });
});

describe("runHeadlessSession", () => {
  it("reads a session that ends by itself", async () => {
    const sessionEvents = await runHeadlessSession(fakeHeadlessSession(), runArgumentsFor("complete"), process.env);
    expect(sessionEvents.slice(0, -1)).toEqual([
      { type: HarnessSessionEventType.ToolCall, tool: "Bash", arguments: { command: "ls" } },
      { type: HarnessSessionEventType.Message, text: "All done." },
    ]);
    expect(sessionEndOf(sessionEvents)).toMatchObject({ outcome: HarnessSessionOutcome.Completed, exitCode: 3, stderr: "warning: something on stderr\n" });
  });

  it("ends a live session at its first skill open, with every traced call read", async () => {
    const startedAt = Date.now();
    const sessionEvents = await runHeadlessSession(
      fakeHeadlessSession(),
      runArgumentsFor("trace-and-hang", { stopRule: { isStoppedAtSkillOpen: true } }),
      process.env,
    );
    expect(Date.now() - startedAt).toBeLessThan(15_000);
    expect(sessionEvents.filter((sessionEvent) => sessionEvent.type === HarnessSessionEventType.SkillOpened)).toEqual([
      { type: HarnessSessionEventType.SkillOpened, skill: "muggle-test" },
    ]);
    expect(sessionEndOf(sessionEvents)).toMatchObject({ outcome: HarnessSessionOutcome.Stopped, exitCode: null });
  }, 20_000);

  it("kills a session at its deadline", async () => {
    const sessionEvents = await runHeadlessSession(fakeHeadlessSession(), runArgumentsFor("hang", { timeoutMs: 500 }), process.env);
    expect(sessionEndOf(sessionEvents)).toMatchObject({ outcome: HarnessSessionOutcome.TimedOut, exitCode: null });
  }, 20_000);

  it("reports a harness that cannot be launched", async () => {
    const sessionEvents = await runHeadlessSession(fakeHeadlessSession("no-such-harness-executable"), runArgumentsFor("complete"), process.env);
    const sessionEnd = sessionEndOf(sessionEvents);
    expect(sessionEnd.outcome).toBe(HarnessSessionOutcome.FailedToStart);
    expect(sessionEnd.failureText).toMatch(/ENOENT/);
  });
});
