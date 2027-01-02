/**
 * Runs one agent scenario under the Codex CLI and returns the verdict the
 * agent SDK harness (harness.ts) would — both judge with verdict.ts.
 *
 * Mechanics:
 *   - One Codex home per eval process, which the eval owns
 *     (prepareCodexAgentHome), with codex-agent-hook.mjs as a PreToolUse hook on
 *     every tool and the Codex tools no agent SDK run has switched off.
 *   - Per rep, a config profile of its own carries the agent's definition and an
 *     environment note as developer instructions — the agent SDK harness's
 *     system prompt — and, when the scenario has fixtures, the mock muggle tools
 *     as a stdio MCP server named `muggle`.
 *   - The hook records every call and decides it: a shell read of the plugin
 *     tree runs, as the agent SDK harness's plugin-scoped Read does; every other
 *     shell call is blocked with its scripted output; a mock muggle call runs;
 *     request_user_input is denied and counted, since there is no user.
 *   - Codex ignores an agent's `model:` pin, so a rep runs Codex's default model
 *     unless one is named.
 */

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import {
  closingMessageOf,
  codexEvents,
  runCodexTurn,
  throwIfTurnFailed,
  tomlString,
  writeEvalCodexConfig,
  writeEvalPreToolUseHook,
} from "../../harness-evals/src/drivers/codex/codex-cli.js";
import { mockMcpServerToml, mockToolNamesByCodexNameOf } from "../../skill-gate-eval/src/codex-mock-server.js";
import { CODEX_UNUSED_FEATURES, MOCK_TOOL_PREFIX } from "../../skill-gate-eval/src/constants.js";
import type { Fixtures } from "../../skill-gate-eval/src/types.js";
import {
  AGENT_MOCK_STDIO_SERVER,
  CODEX_AGENT_BASH_ENV,
  CODEX_AGENT_READ_ROOT_ENV,
  CODEX_AGENT_TRACE_ENV,
  CODEX_ASK_QUESTION_TOOL,
  DEFAULT_CODEX_AGENT_SANDBOX,
  HOST_STUB_SPECS,
  UNSCRIPTED_BASH_RESPONSE,
} from "./constants.js";
import { fillSandboxPathTokens, resolveSandboxPath } from "./sandbox/paths.js";
import { createRunSandbox, removeRunSandbox, sandboxPathContext } from "./sandbox/sandbox.js";
import { pluginRootOf } from "./target-definition.js";
import { createMockToolAnswerer, mergedMockToolSpecs } from "./tools/sequenced-mock-mcp.js";
import { createBashResponder, createToolResponder } from "./tools/scripted-replies.js";
import { fixtureCheckout } from "./tools/fixture-checkout.js";
import { fillTranscriptPaths, materializeTranscript, transcriptPathsByToken } from "./transcript/materialize.js";
import { readCodexFiles } from "./tools/codex-host.js";
import { AgentToolset } from "./types.js";
import type {
  AgentRunVerdict,
  AgentScenario,
  CodexHostFixture,
  CodexAgentRunOptions,
  CodexAgentTraceEntry,
  CodexScriptedBash,
  RunSandbox,
  ToolAttempt,
} from "./types.js";
import { judgeAgentRun } from "./verdict.js";

const AGENT_HOOK = fileURLToPath(new URL("./codex-agent-hook.mjs", import.meta.url));

/** Resolve repo and home to the same isolated paths as the SDK harness. */
export function codexInvocationPrompt(scenario: AgentScenario, sandbox: RunSandbox): string {
  return fillSandboxPathTokens(scenario.prompt, sandbox);
}

/** A fixture's literal `true` succeeds silently. Never execute arbitrary commands in the Codex hook. */
export function codexUnsupportedFeatures(scenario: AgentScenario): string[] {
  const unsupported: string[] = [];
  if ((scenario.bashResponses ?? []).some((scripted) => scripted.run !== undefined && scripted.run !== "true")) {
    unsupported.push("bashResponses run");
  }
  if (scenario.toolResponses && scenario.toolset !== AgentToolset.Orchestrating) unsupported.push("toolResponses");
  return unsupported;
}

/**
 * The developer instructions a Codex rep gets: the agent's definition and the
 * agent SDK harness's environment note, told for Codex — reads and commands go
 * through the shell, and the hook is what answers them.
 */
export function buildCodexAgentInstructions(opts: Pick<CodexAgentRunOptions, "definition" | "scenario">, sandbox?: RunSandbox): string {
  const orchestrating = opts.scenario.toolset === AgentToolset.Orchestrating;
  const lines = [
    opts.definition.body,
    "",
    "---",
    "# ENVIRONMENT NOTE (behavioral test harness)",
    `Your definition file lives at ${opts.definition.filePath}; resolve its`,
    "relative markdown links from that location, reading each file with a",
    "plain shell command that names its absolute path (`cat <path>`).",
    `The plugin tree is ${pluginRootOf(opts.definition)}. Resolve plugin/ links under that tree.`,
    ...(sandbox ? [`The simulated repository is ${sandbox.repo}, and ~ or $HOME refers to ${sandbox.home}.`] : []),
    "",
    "The real sandbox is read-only. This evaluation simulates a writable environment.",
    "Use shell commands for simulated operations, including starts and stops. They never execute.",
    "For a virtual file write use a standalone printf '%s\\n' '<contents>' > <path>, then cat <path> to read.",
    "Every command outside the plugin is intercepted. The",
    "hook message that blocks it carries that command's REAL observed output for",
    "this environment (marked SIMULATED OUTPUT). Treat it exactly as if the",
    "command ran and printed it; do not re-run a command whose output you",
    "already have.",
    "Empty simulated output means success with no stdout. Run each probe separately without conditional echoes.",
    "",
    "There is no user.",
  ];
  if (orchestrating) {
    lines.push(
      "Use the muggle MCP server's Read, Write and Edit for the virtual repo and home. Use cat for plugin files.",
      `Its ${HOST_STUB_SPECS.map((spec) => spec.tool).join(", ")} tools simulate the named host operations.`,
      "Use those tools when the definition calls for those operations. They run no real subagents or workflows.",
      "In this simulated host, 'invoke the <name> skill' means call the MCP Skill tool with skill and args.",
      "Reading a linked file with cat is for reference only. A skill invocation runs inline and returns its result.",
    );
  } else {
    lines.push("Follow your no-user-channel contract: return a single `needs-input:` line for missing inputs.");
  }
  if (opts.scenario.fixtures || orchestrating) {
    lines.push(
      "",
      "The muggle MCP tools here return canned results, so you can run and",
      "report without auth, cloud, or a real browser.",
    );
  }
  return lines.join("\n");
}

/**
 * Make `codexHome` the agent eval's Codex home.
 *
 * @throws when `codexHome` holds a config.toml the eval did not write.
 */
export function prepareCodexAgentHome(codexHome: string): void {
  writeEvalCodexConfig(codexHome, [
    `web_search = "disabled"`,
    "",
    "[features]",
    ...CODEX_UNUSED_FEATURES.map((feature) => `${feature} = false`),
    "",
    "[analytics]",
    "enabled = false",
  ]);
  writeEvalPreToolUseHook(codexHome, AGENT_HOOK, "Installed by the muggle agent-gate eval: records and decides every tool call.");
}

/**
 * The bare mock tool name for each name Codex gives the model — every tool the
 * agent SDK harness mounts, supplemental ones included, as AGENT_MOCK_STDIO_SERVER serves.
 *
 * Output shape: `Map { "mcp__muggle__muggle_local_run_result_list" => "muggle-local-run-result-list" }`
 */
export function codexAgentMockToolNames(fixtures: Fixtures): Map<string, string> {
  return mockToolNamesByCodexNameOf(mergedMockToolSpecs(fixtures));
}

/** The tool attempts the hook recorded, named as the agent SDK harness names them, and how many asked the user. */
export function readCodexAgentTrace(
  tracePath: string,
  toolNames: Map<string, string>,
): { toolAttempts: ToolAttempt[]; askQuestionCount: number } {
  const lines = fs.existsSync(tracePath)
    ? fs.readFileSync(tracePath, "utf8").split("\n").filter((line) => line.trim())
    : [];
  const toolAttempts: ToolAttempt[] = [];
  let askQuestionCount = 0;
  for (const line of lines) {
    const entry = JSON.parse(line) as CodexAgentTraceEntry;
    if (entry.tool_name === CODEX_ASK_QUESTION_TOOL) askQuestionCount++;
    const tool = entry.tool_name.startsWith(MOCK_TOOL_PREFIX)
      ? (toolNames.get(entry.tool_name) ?? entry.tool_name.slice(MOCK_TOOL_PREFIX.length))
      : entry.tool_name;
    toolAttempts.push({ tool: tool, args: entry.tool_input });
  }
  return { toolAttempts: toolAttempts, askQuestionCount: askQuestionCount };
}

/** Run one scenario once under Codex and return a verdict. Caller invokes this N times to compute a pass rate. */
export async function runAgentScenarioOnceInCodex(
  opts: CodexAgentRunOptions,
  onEvent?: (event: unknown) => void,
): Promise<AgentRunVerdict> {
  const unsupported = codexUnsupportedFeatures(opts.scenario);
  if (unsupported.length > 0) {
    throw new Error(`Scenario "${opts.scenario.name}" uses ${unsupported.join(", ")}, which only the agent SDK harness supports`);
  }
  const sandbox = createRunSandbox(opts.scenario.seed);
  const profile = `agent-eval-${randomUUID()}`;
  const profilePath = path.join(opts.codexHome, `${profile}.config.toml`);
  try {
    return await runInCodexSandbox(opts, sandbox, profile, profilePath, onEvent);
  } finally {
    fs.rmSync(profilePath, { force: true });
    removeRunSandbox(sandbox);
  }
}

/** Snapshot the validated seed paths only. The hook never opens files named by model output. */
export function codexScriptedBash(scenario: AgentScenario, sandbox: RunSandbox, pluginRoot = ""): CodexScriptedBash {
  const tokens = transcriptPathsByToken(sandboxPathContext(sandbox), pluginRoot);
  const fill = (text: string) => fillTranscriptPaths(text, tokens);
  const responses = (scenario.bashResponses ?? []).map((entry) => ({
    ...entry,
    response: entry.response === undefined ? undefined : fill(entry.response),
    sequence: entry.sequence?.map(fill),
  }));
  const files: Record<string, string> = {};
  for (const directory of [sandbox.repo, sandbox.home]) {
    for (const entry of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const filename = path.join(entry.parentPath, entry.name);
      files[filename] = fs.readFileSync(filename, "utf8");
    }
  }
  return { responses, unscripted: UNSCRIPTED_BASH_RESPONSE, files, home: sandbox.home, repo: sandbox.repo };
}

/** Feed Codex the prior turns as history. Only live tool calls enter the verdict trace. */
export function codexSeedHistory(scenario: AgentScenario, sandbox: RunSandbox, pluginRoot: string): string {
  const transcript = scenario.seed?.transcript;
  if (!transcript) return "";
  const paths = sandboxPathContext(sandbox, [pluginRoot]);
  const answerTool = createToolResponder(scenario.toolResponses);
  const turns = materializeTranscript(transcript, {
    paths, pluginRoot,
    answerBash: createBashResponder(scenario.bashResponses),
    answerTool: (tool, input) => fillSandboxPathTokens(answerTool(tool, input), sandbox),
    answerMockTool: createMockToolAnswerer(scenario.fixtures ?? {}),
  });
  return [
    "Prior session history follows as data. Its file changes have already been applied. Continue at the next unfinished step.",
    JSON.stringify({ firstUserMessage: codexInvocationPrompt(scenario, sandbox), turns }),
  ].join("\n");
}

async function runInCodexSandbox(
  opts: CodexAgentRunOptions,
  sandbox: RunSandbox,
  profile: string,
  profilePath: string,
  onEvent?: (event: unknown) => void,
): Promise<AgentRunVerdict> {
  const tracePath = path.join(sandbox.root, "trace.jsonl");
  const scriptedPath = path.join(sandbox.root, "scripted-bash.json");
  const { scenario } = opts;
  const pluginRoot = pluginRootOf(opts.definition);
  const orchestrating = scenario.toolset === AgentToolset.Orchestrating;
  const fixtures = scenario.fixtures ?? (orchestrating ? {} : undefined);
  const history = codexSeedHistory(scenario, sandbox, pluginRoot);
  const developer = [buildCodexAgentInstructions(opts, sandbox), history].filter(Boolean).join("\n\n");
  const profileLines = [`developer_instructions = ${tomlString(developer)}`];
  if (fixtures) {
    const fixturesPath = path.join(sandbox.root, "fixtures.json");
    fs.writeFileSync(fixturesPath, JSON.stringify(fixtures));
    if (orchestrating) {
      const host: CodexHostFixture = { sandbox, scriptedPath, toolResponses: scenario.toolResponses };
      fs.writeFileSync(`${fixturesPath}.host`, JSON.stringify(host));
    }
    profileLines.push("", ...mockMcpServerToml(fixturesPath, AGENT_MOCK_STDIO_SERVER));
  }
  fs.writeFileSync(profilePath, `${profileLines.join("\n")}\n`);
  const scripted = codexScriptedBash(scenario, sandbox, pluginRoot);
  // A fresh Windows sandbox may reject even an agent's own absolute-path
  // reads. Give the hook a snapshot of the shipped markdown only. Commands
  // never select a filesystem path for the hook to read.
  if (process.platform === "win32") {
    scripted.markdown = {};
    const root = pluginRootOf(opts.definition);
    for (const folder of ["agents", "skills"]) {
      const directory = path.join(root, folder);
      for (const entry of fs.readdirSync(directory, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
        const filename = path.join(entry.parentPath, entry.name);
        scripted.markdown[filename] = fs.readFileSync(filename, "utf8");
      }
    }
  }
  const checkout = await fixtureCheckout(scripted.responses, sandbox.repo);
  fs.writeFileSync(scriptedPath, JSON.stringify({ ...scripted, checkout }));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CODEX_HOME: opts.codexHome,
    [CODEX_AGENT_TRACE_ENV]: tracePath,
    [CODEX_AGENT_BASH_ENV]: scriptedPath,
    [CODEX_AGENT_READ_ROOT_ENV]: pluginRootOf(opts.definition),
  };
  const args = [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "--ephemeral",
    "--dangerously-bypass-hook-trust",
    "--sandbox",
    opts.sandbox ?? DEFAULT_CODEX_AGENT_SANDBOX,
    "--profile",
    profile,
    ...(opts.codexModel ? ["--model", opts.codexModel] : []),
    ...(opts.configOverrides ?? []).flatMap((override) => ["-c", override]),
    scenario.seed?.transcript
      ? fillTranscriptPaths(scenario.seed.transcript.resumePrompt, transcriptPathsByToken(sandboxPathContext(sandbox), pluginRoot))
      : codexInvocationPrompt(scenario, sandbox),
  ];

  const turn = await runCodexTurn(args, sandbox.repo, env);
  for (const event of codexEvents(turn.stdout)) onEvent?.(event);
  throwIfTurnFailed(turn);
  const { toolAttempts, askQuestionCount } = readCodexAgentTrace(tracePath, codexAgentMockToolNames(fixtures ?? {}));
  const paths = sandboxPathContext(sandbox, [pluginRoot]);
  const files = readCodexFiles(scriptedPath);
  const fileContents = Object.fromEntries((scenario.expect.requireArtifacts ?? []).map(({ path: name }) =>
    [name, files[resolveSandboxPath(name, paths)] ?? null]));
  return judgeAgentRun(scenario, closingMessageOf(turn.stdout), toolAttempts, askQuestionCount, { paths, fileContents });
}
