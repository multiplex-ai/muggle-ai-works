import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MINIMUM_TOKENS_PER_SECOND,
  MODEL_SIZES_ON_DISK_GB,
  MODEL_TIERS,
} from "../../cli/local-setup/local-setup-constants.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const SKILLS_DIR = path.join(REPO_ROOT, "plugin", "skills");

const LOCAL_SETUP_SKILL = path.join(SKILLS_DIR, "muggle-local-setup", "SKILL.md");
const ALIAS_SKILL = path.join(SKILLS_DIR, "mlocalsetup", "SKILL.md");
const ALIAS_COMMAND = path.join(REPO_ROOT, "plugin", "commands", "mlocalsetup.md");
const ALIASES_FILE = path.join(SKILLS_DIR, "_aliases.json");
const ROUTER_SKILL = path.join(SKILLS_DIR, "muggle", "SKILL.md");
const ROUTING_ENTRANCES = path.join(REPO_ROOT, "internal", "skill-routing-eval", "entrances.md");
const CLI_REGISTRATION = path.join(REPO_ROOT, "packages", "commands", "src", "cli", "run-cli.ts");
const README = path.join(REPO_ROOT, "README.md");
const RECOMMENDATIONS = path.join(REPO_ROOT, "docs", "local-model-recommendations.md");
const RECOMMENDATIONS_LINK = "(docs/local-model-recommendations.md)";

function read(filePath: string): string {
  return fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n");
}

describe("muggle-local-setup contract", () => {
  it("registers the alias, which forwards to the skill", () => {
    const { aliases: aliases } = JSON.parse(read(ALIASES_FILE)) as { aliases: string[] };

    expect(aliases).toContain("mlocalsetup");
    expect(read(ALIAS_SKILL)).toContain("`muggle-local-setup`");
    expect(read(ALIAS_COMMAND)).toContain("`muggle-local-setup`");
  });

  it("is reachable from the muggle router", () => {
    expect(read(ROUTER_SKILL)).toContain("→ `muggle-local-setup`");
  });

  it("plans with --json before the one run, and relays the output verbatim", () => {
    const skill = read(LOCAL_SETUP_SKILL);

    expect(skill).toContain("`muggle local setup --dry-run --json`");
    expect(skill).toContain("`muggle local setup --yes`");
    expect(skill).toMatch(/verbatim/);
  });

  it("never collects a secret in chat and never touches Claude Code's configuration", () => {
    const skill = read(LOCAL_SETUP_SKILL);

    expect(skill).toMatch(/never collect a secret in chat/i);
    expect(skill).toContain("Never set `ANTHROPIC_BASE_URL`");
    expect(skill).toContain("`ollama launch claude --model <tag>`");
  });

  it("registers `muggle local setup` with its five flags and no option that takes a key", () => {
    const [, localSetupRegistration = ""] = read(CLI_REGISTRATION).split('.command("local")');
    const localSetupOptions = localSetupRegistration.split(".action(")[0];

    for (const flag of ["--dry-run", "--yes", "--json", "--model <tag>", "--base-url <url>"]) {
      expect(localSetupOptions).toContain(`.option("${flag}"`);
    }
    expect(localSetupOptions).not.toMatch(/--(api-)?key\b/);
  });

  it("has a routing-eval entrance with its neighbours' boundaries", () => {
    const [, entrance = ""] = read(ROUTING_ENTRANCES).split("## muggle-local-setup\n");
    const section = entrance.split("\n## ")[0];

    for (const neighbour of ["muggle-model-source", "muggle-login", "none"]) {
      expect(section).toContain(`Boundary vs \`${neighbour}\``);
    }
  });

  it("keeps the recommendations file in step with the tier table the command runs", () => {
    const recommendations = read(RECOMMENDATIONS);
    const [, byMachine = ""] = recommendations.split("## By machine\n");
    const byMachineTable = byMachine.split("\n## ")[0];

    for (const tier of MODEL_TIERS) {
      const tierRow = byMachineTable.split("\n").find((tableLine) => tableLine.startsWith(`| ${tier.label} |`)) ?? "";
      expect(tierRow, tier.label).toContain(`\`${tier.model}\``);
      expect(tierRow, tier.label).toContain(`${MODEL_SIZES_ON_DISK_GB[tier.model]} GB`);
    }
    expect(recommendations).toContain(`at least ${MINIMUM_TOKENS_PER_SECOND} tokens a second`);
    expect(read(README)).toContain(RECOMMENDATIONS_LINK);
  });

  it("is described in the README without calling the setup offline", () => {
    const [, localModelSection = ""] = read(README).split("## Local model\n");
    const section = localModelSection.split("\n## ")[0];

    expect(section).toContain("muggle local setup");
    expect(section).toContain("**Still reaches Muggle's cloud:**");
    expect(section).not.toMatch(/\bfree\b/i);
    expect(section).not.toMatch(/\b(runs|works|is) offline\b/i);
  });
});
