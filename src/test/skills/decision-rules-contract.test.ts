/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins the shared decision files under `plugin/skills/_shared/decisions/`. Every
 * decision file carries the same four headings in order, and the project-resolution
 * rule names the tools, the URL-match rule, the unattended ruling and the routing
 * note format that skills rely on when they link it instead of restating it.
 *
 * Prose is the implementation here. These assertions do NOT catch an agent that
 * reads the rule and ignores it; the agent-gate eval does.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, "../../../plugin/skills");
const DECISIONS_DIR = path.join(SKILLS_DIR, "_shared/decisions");

const DECISION_HEADINGS = ["## Rule", "## Evidence", "## Ask when", "## After an answer"];

const URL_MATCH_SENTENCE =
  "Two URLs match when they differ only in the letter case of scheme or host, an explicit default port (`:443`, `:80`), a trailing slash, or a `#fragment`. A different subdomain, path or query is a different address.";

const INTERACTIVE_PROJECT_SKILLS = [
  "muggle-test",
  "muggle-test-feature-local",
  "muggle-test-import",
  "muggle-test-regenerate-missing",
  "muggle-project-create",
  "muggle-prd-import",
  "muggle-browser-task",
];

const PROJECT_RESOLUTION_LINK = "../_shared/decisions/project-resolution.md";

const UNATTENDED_STOP_SKILLS = [
  "muggle-test",
  "muggle-test-feature-local",
  "muggle-test-import",
  "muggle-test-regenerate-missing",
  "muggle-browser-task",
  "muggle-prd-import",
];

const UNATTENDED_STOP_PREFIX = "Open: a Muggle project for ";

const REMOVED_PROJECT_WORDING = [
  "do NOT auto-select based on repo name or URL matching",
  "never infer from cwd, repo name, or URL guesses",
  "(do not infer)",
  "never auto-select from repo name, branch, or URL heuristics",
  "case-insensitive substring match",
];

// A Windows checkout holds CRLF, and the lookups below match on line boundaries.
const read = (fileName: string): string =>
  fs.readFileSync(path.join(DECISIONS_DIR, fileName), "utf8").replace(/\r\n/g, "\n");

const readSkill = (skillName: string): string =>
  fs.readFileSync(path.join(SKILLS_DIR, skillName, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");

const decisionFileNames = (): string[] =>
  fs.readdirSync(DECISIONS_DIR).filter((fileName) => fileName.endsWith(".md") && fileName !== "README.md");

describe("decision files", () => {
  it("ships a README and at least the project-resolution rule", () => {
    expect(fs.existsSync(path.join(DECISIONS_DIR, "README.md"))).toBe(true);
    expect(decisionFileNames()).toContain("project-resolution.md");
  });

  it("carries the four headings in order", () => {
    for (const fileName of decisionFileNames()) {
      const headingLines = read(fileName)
        .split("\n")
        .filter((line) => DECISION_HEADINGS.includes(line.trimEnd()))
        .map((line) => line.trimEnd());

      expect(headingLines, fileName).toEqual(DECISION_HEADINGS);
    }
  });
});

describe("project-resolution decision", () => {
  const rule = (): string => read("project-resolution.md");

  it("lists every project through the paged tool", () => {
    expect(rule()).toContain("muggle-remote-project-list");
    expect(rule()).toContain("hasMore");
  });

  it("compares URLs by the one shared URL-match rule", () => {
    expect(rule()).toContain(URL_MATCH_SENTENCE);
  });

  it("never creates a project in an unattended run", () => {
    expect(rule()).toContain("MUGGLE_UNATTENDED");
    expect(rule()).toContain("never create a project");
  });

  it("reads and writes the routing note with its documented shape", () => {
    expect(rule()).toContain(".muggle-ai/routing.json");
    expect(rule()).toMatch(/"version":\s*1/);
    expect(rule()).toMatch(/"areas":\s*\[/);
    expect(rule()).toMatch(/"rings":/);
    expect(rule()).toMatch(/"projectId":/);
  });

  it("names the default by situation and takes none for an unattended run with no PR", () => {
    const askWhen = rule().slice(rule().indexOf("## Ask when"), rule().indexOf("## After an answer"));

    expect(askWhen).toMatch(/Attended: the top candidate/);
    expect(askWhen).toMatch(/Unattended, in a muggle-do cycle that owns a PR: the top candidate/);
    expect(askWhen).toMatch(/Unattended, with no PR to carry the question: no default is taken/);
    expect(askWhen).toContain("`Open:` line naming the candidates");
  });

  it("scopes the question path to the situations that have a default", () => {
    const askWhen = rule().slice(rule().indexOf("## Ask when"), rule().indexOf("## After an answer"));

    expect(askWhen).toContain("Where a default exists (attended, or a muggle-do cycle that owns a PR), ask through the existing question path");
    expect(askWhen).not.toContain("today's path");
  });

  it("decides by evidence, not by a semantic match", () => {
    expect(rule()).not.toContain("semantic match");
  });
});

describe("interactive skills resolve projects by the shared rule", () => {
  it.each(INTERACTIVE_PROJECT_SKILLS)("%s links the project-resolution rule", (skillName) => {
    expect(readSkill(skillName)).toContain(`](${PROJECT_RESOLUTION_LINK})`);
  });

  it.each(INTERACTIVE_PROJECT_SKILLS)("%s no longer carries the removed project wording", (skillName) => {
    const skill = readSkill(skillName);

    for (const removedWording of REMOVED_PROJECT_WORDING) {
      expect(skill, removedWording).not.toContain(removedWording);
    }
  });

  it("states the URL-match sentence only in the rule", () => {
    const skillNames = fs
      .readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(SKILLS_DIR, entry.name, "SKILL.md")))
      .map((entry) => entry.name);

    expect(skillNames.filter((skillName) => readSkill(skillName).includes(URL_MATCH_SENTENCE))).toEqual([]);
    expect(read("project-resolution.md")).toContain(URL_MATCH_SENTENCE);
  });

  it.each(UNATTENDED_STOP_SKILLS)("%s stops an unattended run with an Open line naming the candidates", (skillName) => {
    const skill = readSkill(skillName);

    expect(skill).toContain(UNATTENDED_STOP_PREFIX);
    expect(skill).toContain("candidates <name (id)>");
    expect(skill).toMatch(/unattended run,? (?:with no PR to carry the question|.*no PR to carry the question,)/);
    expect(skill).toContain("Inside a muggle-do cycle that owns a PR, the rule's default applies.");
  });

  it("keeps the autoSelectProject gate as the switch between picker and silent rule", () => {
    for (const skillName of ["muggle-test", "muggle-test-feature-local", "muggle-test-import", "muggle-test-regenerate-missing"]) {
      const skill = readSkill(skillName);

      expect(skill, skillName).toContain("Gate `autoSelectProject`");
      expect(skill, skillName).toMatch(/`ask` → project list picker with the resolved project first/);
    }
  });
});
