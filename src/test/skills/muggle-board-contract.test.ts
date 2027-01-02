import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { DeclareKind } from "../../cli/board-types.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SKILLS_DIR = path.join(REPO_ROOT, "plugin", "skills");

function read(...segments: string[]): string {
  return fs.readFileSync(path.join(REPO_ROOT, ...segments), "utf8").replace(/\r\n/g, "\n");
}

describe("muggle-board contract", () => {
  it("registers the alias, which forwards to the skill", () => {
    const { aliases: aliases } = JSON.parse(read("plugin", "skills", "_aliases.json")) as { aliases: string[] };
    expect(aliases).toContain("mboard");
    expect(read("plugin", "skills", "mboard", "SKILL.md")).toContain("`muggle-board`");
    expect(read("plugin", "commands", "mboard.md")).toContain("`muggle-board`");
  });

  it("opens the board with the command the CLI serves, and documents every declare kind", () => {
    const skill = fs.readFileSync(path.join(SKILLS_DIR, "muggle-board", "SKILL.md"), "utf8");
    expect(skill).toContain('skillName: "muggle-board"');
    expect(skill).toContain("muggle board --open --view");
    for (const kind of Object.values(DeclareKind)) expect(skill).toContain(`muggle board declare ${kind} `);
  });

  it("is routed to from the menu and the routing eval", () => {
    expect(read("plugin", "skills", "muggle", "SKILL.md")).toContain("→ `muggle-board`");
    expect(read("internal", "skill-routing-eval", "entrances.md")).toContain("## muggle-board");
  });
});
