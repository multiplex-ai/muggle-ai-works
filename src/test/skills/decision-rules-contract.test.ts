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
const DECISIONS_DIR = path.resolve(__dirname, "../../../plugin/skills/_shared/decisions");

const DECISION_HEADINGS = ["## Rule", "## Evidence", "## Ask when", "## After an answer"];

const URL_MATCH_SENTENCE =
  "Two URLs match when they differ only in the letter case of scheme or host, an explicit default port (`:443`, `:80`), a trailing slash, or a `#fragment`. A different subdomain, path or query is a different address.";

// A Windows checkout holds CRLF, and the lookups below match on line boundaries.
const read = (fileName: string): string =>
  fs.readFileSync(path.join(DECISIONS_DIR, fileName), "utf8").replace(/\r\n/g, "\n");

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

  it("decides by evidence, not by a semantic match", () => {
    expect(rule()).not.toContain("semantic match");
  });
});
