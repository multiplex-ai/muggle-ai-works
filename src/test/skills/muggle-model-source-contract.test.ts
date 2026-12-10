import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_DIR = path.join(REPO_ROOT, "plugin", "skills");

const MODEL_SOURCE_SKILL = path.join(SKILLS_DIR, "muggle-model-source", "SKILL.md");
const ALIAS_SKILL = path.join(SKILLS_DIR, "mmodel", "SKILL.md");
const ALIAS_COMMAND = path.join(REPO_ROOT, "plugin", "commands", "mmodel.md");
const ALIASES_FILE = path.join(SKILLS_DIR, "_aliases.json");
const ROUTER_SKILL = path.join(SKILLS_DIR, "muggle", "SKILL.md");
const LLM_SOURCE_OP = path.join(SKILLS_DIR, "muggle-preferences", "ops", "llm-source.md");
const PREFERENCES_DIR = path.join(SKILLS_DIR, "muggle-preferences");
const ONBOARD_OP = path.join(PREFERENCES_DIR, "ops", "onboard.md");
const INIT_SKILL = path.join(SKILLS_DIR, "muggle-init", "SKILL.md");
const FAILURE_MODE_HANDLING = path.join(SKILLS_DIR, "_shared", "failure-mode-handling.md");
const ROUTING_ENTRANCES = path.join(REPO_ROOT, "internal", "skill-routing-eval", "entrances.md");
const CLI_REGISTRATION = path.join(REPO_ROOT, "packages", "commands", "src", "cli", "run-cli.ts");

const SKILL_SLASH_COMMAND = "`/muggle:muggle-model-source`";

function read(filePath: string): string {
  return fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
}

function markdownFilesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return markdownFilesUnder(entryPath);
    }
    return entry.name.endsWith(".md") ? [entryPath] : [];
  });
}

describe("muggle-model-source contract", () => {
  it("registers the alias, which forwards to the skill", () => {
    const { aliases: aliases } = JSON.parse(read(ALIASES_FILE)) as { aliases: string[] };

    expect(aliases).toContain("mmodel");
    expect(read(ALIAS_SKILL)).toContain("`muggle-model-source`");
    expect(read(ALIAS_COMMAND)).toContain("`muggle-model-source`");
  });

  it("is reachable from the muggle router", () => {
    expect(read(ROUTER_SKILL)).toContain("→ `muggle-model-source`");
  });

  it("switches through the preferences op instead of carrying its own copy", () => {
    const skill = read(MODEL_SOURCE_SKILL);

    expect(skill).toContain("](../muggle-preferences/ops/llm-source.md)");
    expect(fs.existsSync(LLM_SOURCE_OP)).toBe(true);
    expect(skill).not.toContain("--base-url");
  });

  it("keeps muggle-preferences from linking back to the skill", () => {
    for (const preferencesFile of markdownFilesUnder(PREFERENCES_DIR)) {
      expect(read(preferencesFile), preferencesFile).not.toContain("](../muggle-model-source/");
      expect(read(preferencesFile), preferencesFile).not.toContain("](../../muggle-model-source/");
    }
  });

  it("never passes a key on a command line", () => {
    expect(read(MODEL_SOURCE_SKILL)).not.toMatch(/--(api-)?key\b/);
    expect(read(MODEL_SOURCE_SKILL)).toMatch(/never collect an API key in chat/i);
  });

  it("gives `muggle llm-source` no option that takes a key", () => {
    const [, llmSourceRegistration = ""] = read(CLI_REGISTRATION).split('.command("llm-source")');
    const llmSourceOptions = llmSourceRegistration.split(".action(")[0];

    expect(llmSourceOptions).toContain('.option("--use <source>"');
    expect(llmSourceOptions).not.toMatch(/--(api-)?key\b/);
  });

  it("is named once the first-run source question is answered", () => {
    expect(read(ONBOARD_OP)).toContain(SKILL_SLASH_COMMAND);
    expect(read(INIT_SKILL)).toContain(SKILL_SLASH_COMMAND);
  });

  it("is suggested on credit stops and provider usage limits, once per session", () => {
    const failureModeHandling = read(FAILURE_MODE_HANDLING);

    expect(failureModeHandling).toContain("`insufficient_balance`");
    expect(failureModeHandling).toContain(SKILL_SLASH_COMMAND);
    expect(failureModeHandling.match(/once per session/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("has a routing-eval entrance with its neighbours' boundaries", () => {
    const [, entrance = ""] = read(ROUTING_ENTRANCES).split("## muggle-model-source\n");
    const section = entrance.split("\n## ")[0];

    for (const neighbour of ["muggle-preferences", "muggle-login", "none"]) {
      expect(section).toContain(`Boundary vs \`${neighbour}\``);
    }
  });
});
