import { afterEach, describe, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("@anthropic-ai/claude-agent-sdk", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@anthropic-ai/claude-agent-sdk")>()),
  query: sdk.query,
}));

const { codexUnsupportedFeatures } = await import("../src/codex-harness.js");
const { HOST_STUB_SERVER_NAME, MOCK_MCP_SERVER_NAME } = await import("../src/constants.js");
const { runAgentScenarioOnce } = await import("../src/harness.js");
const { applyScenarioDefaults } = await import("../src/scenario-defaults.js");
const { AgentToolset, EvalTargetKind } = await import("../src/types.js");
type AgentScenario = import("../src/types.js").AgentScenario;

interface QueryOptions {
  tools: string[];
  mcpServers?: Record<string, unknown>;
  systemPrompt: string;
}

const scenario: AgentScenario = { name: "s", prompt: "go", expect: { outputContains: ["DONE"] } };

async function queryOptionsFor(agentScenario: AgentScenario): Promise<QueryOptions> {
  sdk.query.mockReturnValue(
    (async function* () {
      yield { type: "result", subtype: "success", result: "DONE" };
    })(),
  );
  await runAgentScenarioOnce({
    definition: {
      kind: EvalTargetKind.Agent,
      name: "a",
      modelAlias: "sonnet",
      model: "claude-sonnet-4-6",
      body: "contract",
      filePath: "/repo/plugin/agents/a.md",
    },
    scenario: agentScenario,
  });
  return (sdk.query.mock.calls.at(-1)![0] as { options: QueryOptions }).options;
}

describe("agent toolset", () => {
  afterEach(() => sdk.query.mockReset());

  it("keeps an agent that names no toolset on Read, Bash and AskUserQuestion with the needs-input reminder", async () => {
    const options = await queryOptionsFor(scenario);

    expect(options.tools).toEqual(["Read", "Bash", "AskUserQuestion"]);
    expect(options.mcpServers).toBeUndefined();
    expect(options.systemPrompt).toContain("needs-input:");
  });

  it("gives an orchestrating agent the skill tools, and leaves its decision channel to its definition", async () => {
    const options = await queryOptionsFor({ ...scenario, toolset: AgentToolset.Orchestrating });

    expect(options.tools).toEqual(["Read", "Write", "Edit", "Bash", "AskUserQuestion"]);
    expect(Object.keys(options.mcpServers ?? {}).sort()).toEqual([HOST_STUB_SERVER_NAME, MOCK_MCP_SERVER_NAME].sort());
    expect(options.systemPrompt).toContain("mcp__eval_host__Skill");
    expect(options.systemPrompt).not.toContain("needs-input:");
  });

  it("takes the file's default toolset unless the scenario names its own", () => {
    const defaults = { toolset: AgentToolset.Orchestrating };

    expect(applyScenarioDefaults(scenario, defaults).toolset).toBe(AgentToolset.Orchestrating);
    expect(applyScenarioDefaults({ ...scenario, toolset: AgentToolset.Reporting }, defaults).toolset).toBe(AgentToolset.Reporting);
  });

  it("names the orchestrating toolset as one Codex cannot run", () => {
    expect(codexUnsupportedFeatures({ ...scenario, toolset: AgentToolset.Orchestrating })).toEqual(["orchestrating toolset"]);
    expect(codexUnsupportedFeatures(scenario)).toEqual([]);
  });
});
