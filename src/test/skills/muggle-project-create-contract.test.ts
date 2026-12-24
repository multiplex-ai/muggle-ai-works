import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_DIR = path.join(REPO_ROOT, "plugin", "skills");

const PROJECT_CREATE_SKILL = path.join(SKILLS_DIR, "muggle-project-create", "SKILL.md");
const ALIAS_SKILL = path.join(SKILLS_DIR, "mproject", "SKILL.md");
const ALIAS_COMMAND = path.join(REPO_ROOT, "plugin", "commands", "mproject.md");
const ALIASES_FILE = path.join(SKILLS_DIR, "_aliases.json");
const ROUTER_SKILL = path.join(SKILLS_DIR, "muggle", "SKILL.md");
const SKILLS_CONVENTIONS = path.join(SKILLS_DIR, "CLAUDE.md");
const CRITICAL_PATHS = path.join(REPO_ROOT, "docs", "critical-paths.md");
// The recorded MCP tool surface lists every tool the server advertises, local and remote.
const TOOL_SURFACE_SNAPSHOT = path.join(REPO_ROOT, "packages", "mcps", "src", "test", "__snapshots__", "mcp-tool-surface.test.ts.snap");
const EVAL_MOCK_TOOLS = path.join(REPO_ROOT, "internal", "skill-gate-eval", "src", "mock-tools.ts");

const DETECTION_TOOL = "muggle-remote-workflow-start-test-case-detection";

// The eval scenarios match these questions by substring, so a reworded question silently stops being judged.
const FLOW_PICKER_QUESTION = "Which of these flows should I approve?";
const OWNER_QUESTION = "Who should own the new project for";

// A Windows checkout holds CRLF, and the section lookups below match on line boundaries.
function read(filePath: string): string {
  return fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
}

function toolsNamedBySkill(): string[] {
  return [...new Set(read(PROJECT_CREATE_SKILL).match(/muggle-(?:remote|local)-[a-z0-9-]+/g) ?? [])];
}

describe("muggle-project-create contract", () => {
  it("registers the alias, its command and its Codex policy", () => {
    const { aliases: aliases } = JSON.parse(read(ALIASES_FILE)) as { aliases: string[] };

    expect(aliases).toContain("mproject");
    expect(read(ALIAS_COMMAND)).toContain("`muggle-project-create`");
    expect(read(ALIAS_SKILL)).toContain("`muggle-project-create`");
    expect(read(ALIAS_SKILL)).toContain("disable-model-invocation: true");
  });

  it("is reachable from the /muggle router", () => {
    expect(read(ROUTER_SKILL)).toContain("→ `muggle-project-create`");
  });

  it("runs on the sonnet tier the conventions list it under", () => {
    const sonnetRow = read(SKILLS_CONVENTIONS)
      .split("\n")
      .find((line) => line.startsWith("| `sonnet` |"));

    expect(read(PROJECT_CREATE_SKILL)).toMatch(/^model: sonnet$/m);
    expect(sonnetRow).toContain("`muggle-project-create`");
  });

  it("never starts test case detection itself, since approving a candidate already does", () => {
    const skill = read(PROJECT_CREATE_SKILL);
    const detectionLines = skill.split("\n").filter((line) => line.includes(DETECTION_TOOL));

    expect(detectionLines.length).toBeGreaterThan(0);
    expect(detectionLines.every((line) => /\*\*Never\*\* call/.test(line))).toBe(true);
  });

  it("asks its questions in the wording the eval scenarios match", () => {
    const skill = read(PROJECT_CREATE_SKILL);

    expect(skill).toContain(FLOW_PICKER_QUESTION);
    expect(skill).toContain(OWNER_QUESTION);
  });

  it("finds an existing project by the shared rule and never creates a second one for a matching address", () => {
    const skill = read(PROJECT_CREATE_SKILL);

    expect(skill).toContain("](../_shared/decisions/project-resolution.md)");
    expect(skill).toContain("never create a second project for an address");
  });

  it("names only tools the MCP server advertises and the eval mock stubs", () => {
    const toolSurface = read(TOOL_SURFACE_SNAPSHOT);
    const mock = read(EVAL_MOCK_TOOLS);
    const toolNames = toolsNamedBySkill();

    expect(toolNames.length).toBeGreaterThan(0);
    expect(toolNames.filter((toolName) => !toolSurface.includes(`"${toolName}"`))).toEqual([]);
    expect(toolNames.filter((toolName) => !mock.includes(`"${toolName}"`))).toEqual([]);
  });

  it("closes the critical-paths gap for seeding a project from the live site", () => {
    const seedRow = read(CRITICAL_PATHS)
      .split("\n")
      .find((line) => line.includes("Create a project and seed it from the live site"));

    expect(seedRow).toContain("`/mproject`");
    expect(seedRow).toMatch(/\| Skill \|$/);
  });
});
