import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_DIR = path.join(REPO_ROOT, "plugin", "skills");

const PRD_IMPORT_SKILL = path.join(SKILLS_DIR, "muggle-prd-import", "SKILL.md");
const TEST_IMPORT_SKILL = path.join(SKILLS_DIR, "muggle-test-import", "SKILL.md");
const ALIAS_SKILL = path.join(SKILLS_DIR, "mprd", "SKILL.md");
const ALIAS_CODEX_POLICY = path.join(SKILLS_DIR, "mprd", "agents", "openai.yaml");
const ALIAS_COMMAND = path.join(REPO_ROOT, "plugin", "commands", "mprd.md");
const ALIASES_FILE = path.join(SKILLS_DIR, "_aliases.json");
const ROUTER_SKILL = path.join(SKILLS_DIR, "muggle", "SKILL.md");
const SKILLS_CONVENTIONS = path.join(SKILLS_DIR, "CLAUDE.md");
const CRITICAL_PATHS = path.join(REPO_ROOT, "docs", "critical-paths.md");
const ROUTING_ENTRANCES = path.join(REPO_ROOT, "internal", "skill-routing-eval", "entrances.md");
// The recorded MCP tool surface lists every tool the server advertises, local and remote.
const TOOL_SURFACE_SNAPSHOT = path.join(REPO_ROOT, "packages", "mcps", "src", "test", "__snapshots__", "mcp-tool-surface.test.ts.snap");
const EVAL_MOCK_TOOLS = path.join(REPO_ROOT, "internal", "skill-gate-eval", "src", "mock-tools.ts");

const UPLOAD_TOOL = "muggle-remote-prd-file-upload";
const START_TOOL = "muggle-remote-workflow-start-prd-file-process";
const POLL_TOOL = "muggle-remote-wf-get-prd-process-latest-run";
const STATE_GRAPH_SETTINGS_TOOL = "muggle-remote-test-chaining-settings-update";
const CANDIDATES_READ_TOOL = "muggle-remote-use-case-discovery-memory-get";
const CANDIDATES_APPROVE_TOOL = "muggle-remote-use-case-candidates-approve";
const DETECTION_BATCH_POLL_TOOL = "muggle-remote-wf-get-tc-detect-batch-latest-run";
const SINGLE_DETECTION_START_TOOL = "muggle-remote-workflow-start-test-case-detection";
const STATE_GRAPH_RUN_START_TOOL = "muggle-remote-test-state-graph-run-start";

// A Windows checkout holds CRLF, and the line lookups below match on line boundaries.
function read(filePath: string): string {
  return fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
}

function toolsNamedBy(filePath: string): string[] {
  return [...new Set(read(filePath).match(/muggle-(?:remote|local)-[a-z0-9-]+/g) ?? [])];
}

describe("muggle-prd-import contract", () => {
  it("registers the alias, its command and its Codex policy", () => {
    const { aliases: aliases } = JSON.parse(read(ALIASES_FILE)) as { aliases: string[] };

    expect(aliases).toContain("mprd");
    expect(read(ALIAS_COMMAND)).toContain("`muggle-prd-import`");
    expect(read(ALIAS_SKILL)).toContain("`muggle-prd-import`");
    expect(read(ALIAS_SKILL)).toContain("disable-model-invocation: true");
    expect(read(ALIAS_CODEX_POLICY)).toContain("allow_implicit_invocation: false");
  });

  it("is reachable from the /muggle router", () => {
    expect(read(ROUTER_SKILL)).toContain("→ `muggle-prd-import`");
  });

  it("runs on the sonnet tier the conventions list it under", () => {
    const sonnetRow = read(SKILLS_CONVENTIONS)
      .split("\n")
      .find((line) => line.startsWith("| `sonnet` |"));

    expect(read(PRD_IMPORT_SKILL)).toMatch(/^model: sonnet$/m);
    expect(sonnetRow).toContain("`muggle-prd-import`");
  });

  it("triggers on the phrasings users import a PRD with", () => {
    const description = read(PRD_IMPORT_SKILL).match(/^description: (.*)$/m)?.[1] ?? "";

    expect(description).toContain("import my PRD");
    expect(description).toContain("upload this spec");
    expect(description).toContain("turn this PRD into tests");
  });

  it("uploads by file path, never by base64 the model builds", () => {
    const uploadLines = read(PRD_IMPORT_SKILL)
      .split("\n")
      .filter((line) => line.includes(UPLOAD_TOOL));

    expect(uploadLines.some((line) => line.includes("`filePath`"))).toBe(true);
    expect(read(PRD_IMPORT_SKILL)).not.toContain("contentBase64");
  });

  it("reports a file already in the project instead of importing it twice", () => {
    expect(read(PRD_IMPORT_SKILL)).toContain("This file has already been uploaded to this project as");
    expect(read(PRD_IMPORT_SKILL)).toContain("**Already imported**");
  });

  it("offers the import's proposals and approves the user's choice as one batch", () => {
    const skill = read(PRD_IMPORT_SKILL);
    const approveLines = skill.split("\n").filter((line) => line.includes(CANDIDATES_APPROVE_TOOL));

    expect(skill).toContain(CANDIDATES_READ_TOOL);
    expect(skill).toContain("`useCase.sourceMetadata.prdFileId`");
    expect(approveLines.some((line) => line.includes("**once**"))).toBe(true);
    expect(approveLines.some((line) => line.includes(`**Never** call \`${SINGLE_DETECTION_START_TOOL}\``))).toBe(true);
    expect(skill).toContain(DETECTION_BATCH_POLL_TOOL);
    expect(skill).toContain("`testCaseDetectionBatchWorkflowRuntimeId`");
    expect(skill).not.toContain("use cases created");
  });

  it("never turns the test state graph on by itself", () => {
    const settingsLines = read(PRD_IMPORT_SKILL)
      .split("\n")
      .filter((line) => line.includes(STATE_GRAPH_SETTINGS_TOOL));

    expect(settingsLines.length).toBeGreaterThan(0);
    expect(settingsLines.every((line) => line.includes("Never turn it on unasked"))).toBe(true);
  });

  it("offers a graph run when the agent was turned on with no graph, and never starts one unasked", () => {
    const skill = read(PRD_IMPORT_SKILL);

    expect(skill).toContain("`hasStateGraph`");
    expect(skill).toContain(STATE_GRAPH_RUN_START_TOOL);
    expect(skill).toContain("Never start a run unasked");
  });

  it("leaves muggle-test-import routing PRDs to it rather than restating the PRD procedure", () => {
    const testImportSkill = read(TEST_IMPORT_SKILL);

    expect(testImportSkill).toContain("[`muggle-prd-import`](../muggle-prd-import/SKILL.md)");
    for (const prdTool of [UPLOAD_TOOL, START_TOOL, POLL_TOOL]) {
      expect(testImportSkill).not.toContain(prdTool);
    }
  });

  it("names only tools the MCP server advertises and the eval mock stubs", () => {
    const toolSurface = read(TOOL_SURFACE_SNAPSHOT);
    const mock = read(EVAL_MOCK_TOOLS);
    const toolNames = toolsNamedBy(PRD_IMPORT_SKILL);

    expect(toolNames.length).toBeGreaterThan(0);
    expect(toolNames.filter((toolName) => !toolSurface.includes(`"${toolName}"`))).toEqual([]);
    expect(toolNames.filter((toolName) => !mock.includes(`"${toolName}"`))).toEqual([]);
  });

  it("has a routing entrance and a critical-paths row", () => {
    const seedRow = read(CRITICAL_PATHS)
      .split("\n")
      .find((line) => line.includes("Seed from existing tests or PRDs"));

    expect(read(ROUTING_ENTRANCES)).toContain("## muggle-prd-import");
    expect(seedRow).toContain("`/mprd`");
  });
});
