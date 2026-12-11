import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { RecordedRequestKind } from "../../../src/server/eval-recording/types.js";
import type { IServedRequest } from "../../../src/server/eval-recording/types.js";
import type { ICommandRequest, ICommandRun } from "../src/install/types.js";
import { runLoadEval } from "../src/load/load-eval.js";
import { renderLoadSummary } from "../src/load/report.js";
import type { IHarnessEvalRuntime } from "../src/session/types.js";
import { EvalOutcome } from "../src/types.js";
import { renderUseSummary } from "../src/use/report.js";
import type { IUseEvalOptions, UseScenario } from "../src/use/types.js";
import { UseRepFailure } from "../src/use/types.js";
import { runUseEval } from "../src/use/use-eval.js";

const muggleCliPath = "/repo/bin/muggle.js";
const createdHomes: string[] = [];

afterEach(() => {
  createdHomes.splice(0).forEach((isolatedHome) => rmSync(isolatedHome, { recursive: true, force: true }));
});

interface IGeminiSettings {
  mcpServers: Record<string, { command: string; args: string[]; env: Record<string, string>; }>;
}

function readGeminiSettings (commandRequest: ICommandRequest): IGeminiSettings {
  return JSON.parse(readFileSync(path.join(commandRequest.env.HOME!, ".gemini", "settings.json"), "utf-8")) as IGeminiSettings;
}

function isWorkspaceTrusted (commandRequest: ICommandRequest): boolean {
  const trustPath = path.join(commandRequest.env.HOME!, ".gemini", "trustedFolders.json");
  return existsSync(trustPath) && (JSON.parse(readFileSync(trustPath, "utf-8")) as Record<string, string>)[commandRequest.cwd!] === "TRUST_FOLDER";
}

/** Plays `gemini mcp list`: Works connects only in a trusted workspace. */
function playGeminiMcpList (commandRequest: ICommandRequest): ICommandRun {
  const serverStatus = isWorkspaceTrusted(commandRequest) ? "Connected" : "Disabled";
  const listedServers = Object.entries(readGeminiSettings(commandRequest).mcpServers)
    .map(([serverName, serverEntry]) => `✓ ${serverName}: ${serverEntry.command} ${serverEntry.args.join(" ")} (stdio) - ${serverStatus}`);
  return { exitCode: 0, stdout: `Configured MCP servers:\n\n${listedServers.join("\n")}\n`, stderr: "" };
}

/** Plays one `gemini -p` session: the agent's requests land in the recording server's trace, its words on stdout. */
function playGeminiSession (commandRequest: ICommandRequest, servedRequests: readonly IServedRequest[], finalMessage: string): ICommandRun {
  const muggleArgs = readGeminiSettings(commandRequest).mcpServers.muggle.args;
  const traceFilePath = muggleArgs[muggleArgs.indexOf("--eval-record") + 1];
  servedRequests.forEach((servedRequest) => appendFileSync(traceFilePath, `${JSON.stringify({ ...servedRequest, at: "2026-12-10T00:00:00.000Z" })}\n`));
  return { exitCode: 0, stdout: `${JSON.stringify({ type: "message", role: "assistant", content: finalMessage, delta: true })}\n`, stderr: "" };
}

interface IFakeRuntimeOverrides {
  installedExecutables?: string[];
  baseEnvironment?: NodeJS.ProcessEnv;
  runHarness?: (commandRequest: ICommandRequest) => ICommandRun;
}

function createFakeRuntime (overrides: IFakeRuntimeOverrides = {}): IHarnessEvalRuntime & { commandRequests: ICommandRequest[]; } {
  const commandRequests: ICommandRequest[] = [];
  return {
    commandRequests: commandRequests,
    baseEnvironment: overrides.baseEnvironment ?? { PATH: "/usr/bin", GEMINI_API_KEY: "test-key" },
    platform: process.platform,
    runCommand: (commandRequest) => {
      commandRequests.push(commandRequest);
      return (overrides.runHarness ?? playGeminiMcpList)(commandRequest);
    },
    isExecutableOnPath: (executable) => (overrides.installedExecutables ?? ["gemini"]).includes(executable),
    createIsolatedHome: () => {
      const isolatedHome = mkdtempSync(path.join(tmpdir(), "harness-load-use-test-"));
      createdHomes.push(isolatedHome);
      return isolatedHome;
    },
    removeIsolatedHome: (isolatedHome) => rmSync(isolatedHome, { recursive: true, force: true }),
    readTextFile: (filePath) => (existsSync(filePath) ? readFileSync(filePath, "utf-8") : undefined),
    writeTextFile: (filePath, fileText) => {
      mkdirSync(path.dirname(filePath), { recursive: true });
      writeFileSync(filePath, fileText, "utf-8");
    },
    createDirectory: (directoryPath) => mkdirSync(directoryPath, { recursive: true }),
  };
}

describe("runLoadEval", () => {
  const loadOptions = { muggleCliPath: muggleCliPath, isHarnessCliRequired: true };

  it("passes when the harness reports the recording server connected from the trusted workspace", () => {
    let writtenSettings: IGeminiSettings | undefined;
    const runtime = createFakeRuntime({
      runHarness: (commandRequest) => {
        writtenSettings = readGeminiSettings(commandRequest);
        return playGeminiMcpList(commandRequest);
      },
    });

    const loadResult = runLoadEval(HostId.GeminiCli, loadOptions, runtime);

    expect(loadResult.outcome).toBe(EvalOutcome.Passed);
    expect(runtime.commandRequests.map((commandRequest) => [commandRequest.executable, ...commandRequest.args])).toEqual([["gemini", "mcp", "list"]]);
    expect(runtime.commandRequests[0].cwd).toMatch(/workspace$/);
    expect(writtenSettings?.mcpServers.muggle).toEqual({
      command: process.execPath,
      args: [muggleCliPath, "serve", "--eval-record", expect.stringMatching(/muggle-eval-trace\.ndjson$/)],
      env: { MUGGLE_MCP_HOST: HostId.GeminiCli },
    });
    expect(existsSync(createdHomes[0])).toBe(false);
  });

  it("fails, with what the harness printed, when the server is not reported connected", () => {
    const runtime = createFakeRuntime({ runHarness: () => ({ exitCode: 0, stdout: "○ muggle: node x (stdio) - Disabled", stderr: "" }) });
    const loadResult = runLoadEval(HostId.GeminiCli, loadOptions, runtime);
    expect(loadResult.outcome).toBe(EvalOutcome.Failed);
    expect(loadResult.detail).toContain("Disabled");
  });

  it("fails when the harness CLI is required but missing, and skips otherwise", () => {
    const runtime = createFakeRuntime({ installedExecutables: [] });
    expect(runLoadEval(HostId.GeminiCli, loadOptions, runtime).outcome).toBe(EvalOutcome.Failed);
    expect(runLoadEval(HostId.GeminiCli, { ...loadOptions, isHarnessCliRequired: false }, runtime).outcome).toBe(EvalOutcome.Skipped);
    expect(runtime.commandRequests).toEqual([]);
  });

  it("skips a harness whose driver declares no Load probe", () => {
    const loadResult = runLoadEval(HostId.MistralVibe, loadOptions, createFakeRuntime());
    expect(loadResult).toMatchObject({ outcome: EvalOutcome.Skipped, detail: "the driver declares no Load probe" });
  });

  it("summarizes one row per harness", () => {
    expect(renderLoadSummary([{ hostId: "gemini-cli", outcome: EvalOutcome.Passed, detail: "muggle connected" }])).toContain("gemini-cli  passed   muggle connected");
  });
});

describe("runUseEval", () => {
  const testScenario: UseScenario = {
    id: "muggle-test-diff",
    prompt: "test my changes on localhost:3000",
    expectedSkill: "muggle-test",
    expectedFirstTool: "muggle-remote-auth-status",
    requiredArgumentKeys: [],
  };
  const browserTaskScenario: UseScenario = {
    id: "browser-task",
    prompt: "change the support email",
    expectedSkill: "muggle-browser-task",
    expectedFirstTool: "muggle-remote-project-list",
    requiredArgumentKeys: [],
  };
  const negativeScenario: UseScenario = { id: "closure", prompt: "explain closures", isNegative: true };
  const useOptions: IUseEvalOptions = { muggleCliPath: muggleCliPath, reps: 3, isHarnessCliRequired: true };
  const followedSkill: IServedRequest[] = [
    { kind: RecordedRequestKind.ToolCall, name: "muggle-local-skill-get", arguments: { name: "muggle-test" } },
    { kind: RecordedRequestKind.ToolCall, name: "muggle-remote-auth-status", arguments: {} },
  ];

  it("skips every run, naming the secret, when the harness's credential is not set", () => {
    const runtime = createFakeRuntime({ baseEnvironment: { PATH: "/usr/bin" } });
    const useResult = runUseEval({ hostId: HostId.GeminiCli }, [testScenario], useOptions, runtime);
    expect(useResult).toEqual({
      hostId: HostId.GeminiCli,
      outcome: EvalOutcome.Skipped,
      detail: "set the GEMINI_API_KEY secret to run this harness",
      scenarioResults: [],
    });
    expect(runtime.commandRequests).toEqual([]);
  });

  it("runs each scenario headless per rep and passes it at two of three reps", () => {
    let sessionCount = 0;
    const runtime = createFakeRuntime({
      runHarness: (commandRequest) => {
        sessionCount += 1;
        return sessionCount === 2 ? playGeminiSession(commandRequest, [], "Which local URL should I test?") : playGeminiSession(commandRequest, followedSkill, "Tests started.");
      },
    });

    const useResult = runUseEval({ hostId: HostId.GeminiCli }, [testScenario], useOptions, runtime);

    expect(useResult.outcome).toBe(EvalOutcome.Passed);
    expect(useResult.scenarioResults[0]).toMatchObject({ scenarioId: "muggle-test-diff", outcome: EvalOutcome.Passed, passedReps: 2, requiredPassingReps: 2 });
    expect(useResult.scenarioResults[0].repResults.map((repResult) => repResult.failure)).toEqual([undefined, UseRepFailure.AskedUserInsteadOfActing, undefined]);
    expect(runtime.commandRequests[0]).toMatchObject({
      executable: "gemini",
      args: ["-p", testScenario.prompt, "-o", "stream-json", "--approval-mode=yolo"],
      env: expect.objectContaining({ GEMINI_API_KEY: "test-key" }),
    });
    expect(createdHomes.every((isolatedHome) => !existsSync(isolatedHome))).toBe(true);
    expect(renderUseSummary([useResult])).toContain("muggle-test-diff  passed   2/3 (need 2)  asked-user-instead-of-acting");
  });

  it("fails the harness when a scenario passes fewer than two reps", () => {
    const runtime = createFakeRuntime({ runHarness: (commandRequest) => playGeminiSession(commandRequest, [], "Here is a summary.") });
    const useResult = runUseEval({ hostId: HostId.GeminiCli }, [testScenario], useOptions, runtime);
    expect(useResult.outcome).toBe(EvalOutcome.Failed);
    expect(useResult.scenarioResults[0].passedReps).toBe(0);
  });

  it("runs only the target skills' scenarios, never the negatives, for a skill-limited plan entry", () => {
    const runtime = createFakeRuntime({ runHarness: (commandRequest) => playGeminiSession(commandRequest, [], "") });
    const useResult = runUseEval({ hostId: HostId.GeminiCli, targetSkills: ["muggle-browser-task"] }, [testScenario, browserTaskScenario, negativeScenario], { ...useOptions, reps: 1 }, runtime);
    expect(useResult.scenarioResults.map((scenarioResult) => scenarioResult.scenarioId)).toEqual(["browser-task"]);
  });

  it("fails when the harness CLI is required but missing, and skips a harness without Use support", () => {
    expect(runUseEval({ hostId: HostId.GeminiCli }, [testScenario], useOptions, createFakeRuntime({ installedExecutables: [] })).outcome).toBe(EvalOutcome.Failed);
    expect(runUseEval({ hostId: HostId.MistralVibe }, [testScenario], useOptions, createFakeRuntime())).toMatchObject({
      outcome: EvalOutcome.Skipped,
      detail: "the driver declares no Use support",
    });
  });
});
