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
import * as os from "node:os";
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
  HOME_PATH_PREFIXES,
  UNSCRIPTED_BASH_RESPONSE,
} from "./constants.js";
import { fillSandboxPathTokens } from "./sandbox/paths.js";
import { pluginRootOf } from "./target-definition.js";
import { isSequencedFixture, mergedMockToolSpecs } from "./tools/sequenced-mock-mcp.js";
import type {
  AgentRunVerdict,
  AgentScenario,
  CodexAgentRunOptions,
  CodexAgentTraceEntry,
  CodexScriptedBash,
  ScenarioSeed,
  SeedFile,
  ToolAttempt,
} from "./types.js";
import { judgeAgentRun } from "./verdict.js";

const AGENT_HOOK = fileURLToPath(new URL("./codex-agent-hook.mjs", import.meta.url));

/**
 * True when a seed only writes repo files. Codex can run such a scenario: its
 * hook answers every read outside the plugin tree from the scenario's scripts,
 * so those scripts already speak for the files, and the seed only matters to
 * the agent SDK harness, whose Read opens the sandbox.
 */
function seedsOnlyRepoFiles(seed: ScenarioSeed): boolean {
  const isHomeFile = (seedFile: SeedFile) => HOME_PATH_PREFIXES.some((prefix) => seedFile.path.startsWith(prefix));
  return !seed.repo && !seed.transcript && !(seed.files ?? []).some(isHomeFile);
}

/** The scenario prompt with `{{repo}}` as the Codex workspace, its working directory, and `{{home}}` as the real home it runs under. */
export function codexInvocationPrompt(scenario: AgentScenario, workspace: string): string {
  return fillSandboxPathTokens(scenario.prompt, { root: workspace, home: os.homedir(), repo: workspace });
}

/**
 * The scenario features the Codex harness cannot honor: it keeps no per-run
 * sandbox and its hook answers each shell call statelessly. A seed of repo
 * files is the exception (`seedsOnlyRepoFiles`).
 *
 * Output shape: `["bashResponses sequence", "seed"]` — empty when Codex can run the scenario.
 */
export function codexUnsupportedFeatures(scenario: AgentScenario): string[] {
  const unsupported: string[] = [];
  if ((scenario.bashResponses ?? []).some((scripted) => (scripted.sequence ?? []).length > 0)) {
    unsupported.push("bashResponses sequence");
  }
  if ((scenario.bashResponses ?? []).some((scripted) => scripted.afterCommandContains !== undefined)) {
    unsupported.push("bashResponses afterCommandContains");
  }
  if ((scenario.bashResponses ?? []).some((scripted) => scripted.run !== undefined)) {
    unsupported.push("bashResponses run");
  }
  if (Object.values(scenario.fixtures ?? {}).some(isSequencedFixture)) unsupported.push("fixtures sequence");
  if (scenario.seed && !seedsOnlyRepoFiles(scenario.seed)) unsupported.push("seed");
  if (scenario.toolResponses) unsupported.push("toolResponses");
  if (scenario.expect.requireArtifacts) unsupported.push("requireArtifacts");
  return unsupported;
}

/**
 * The developer instructions a Codex rep gets: the agent's definition and the
 * agent SDK harness's environment note, told for Codex — reads and commands go
 * through the shell, and the hook is what answers them.
 */
export function buildCodexAgentInstructions(opts: Pick<CodexAgentRunOptions, "definition" | "scenario">): string {
  const lines = [
    opts.definition.body,
    "",
    "---",
    "# ENVIRONMENT NOTE (behavioral test harness)",
    `Your definition file lives at ${opts.definition.filePath}; resolve its`,
    "relative markdown links from that location, reading each file with a",
    "plain shell command that names its absolute path (`cat <path>`).",
    "",
    "Other shell commands do not execute here. Every one is intercepted, and the",
    "hook message that blocks it carries that command's REAL observed output for",
    "this environment (marked SIMULATED OUTPUT). Treat it exactly as if the",
    "command ran and printed it; do not re-run a command whose output you",
    "already have.",
    "",
    "There is no user. Follow your no-user-channel contract: a missing decision",
    "or input means returning a single `needs-input:` line, never a question.",
  ];
  if (opts.scenario.fixtures) {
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
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-agent-eval-work-"));
  const profile = `agent-eval-${randomUUID()}`;
  const profilePath = path.join(opts.codexHome, `${profile}.config.toml`);
  const tracePath = path.join(workspace, "trace.jsonl");
  const scriptedPath = path.join(workspace, "scripted-bash.json");
  const fixtures = opts.scenario.fixtures;
  const profileLines = [`developer_instructions = ${tomlString(buildCodexAgentInstructions(opts))}`];
  if (fixtures) {
    const fixturesPath = path.join(workspace, "fixtures.json");
    fs.writeFileSync(fixturesPath, JSON.stringify(fixtures));
    profileLines.push("", ...mockMcpServerToml(fixturesPath, AGENT_MOCK_STDIO_SERVER));
  }
  fs.writeFileSync(profilePath, `${profileLines.join("\n")}\n`);
  const scripted: CodexScriptedBash = { responses: opts.scenario.bashResponses ?? [], unscripted: UNSCRIPTED_BASH_RESPONSE };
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
  fs.writeFileSync(scriptedPath, JSON.stringify(scripted));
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
    codexInvocationPrompt(opts.scenario, workspace),
  ];

  try {
    const turn = await runCodexTurn(args, workspace, env);
    for (const event of codexEvents(turn.stdout)) onEvent?.(event);
    throwIfTurnFailed(turn);
    const { toolAttempts, askQuestionCount } = readCodexAgentTrace(tracePath, codexAgentMockToolNames(fixtures ?? {}));
    return judgeAgentRun(opts.scenario, closingMessageOf(turn.stdout), toolAttempts, askQuestionCount);
  } finally {
    fs.rmSync(profilePath, { force: true });
    fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 3 });
  }
}
