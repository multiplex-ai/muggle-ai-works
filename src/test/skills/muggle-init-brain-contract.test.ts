import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { BrainRule } from "../../brain/setting/types.js";
import { SETUP_OPTIONS } from "../../brain/setup/constants.js";

const skill = readFileSync(fileURLToPath(new URL("../../../plugin/skills/muggle-init/SKILL.md", import.meta.url)), "utf8").replaceAll("\r\n", "\n");
const step = skill.split("\n").find((line) => line.includes("**Knowledge base.**")) ?? "";

describe("muggle-init's knowledge base step", () => {
  it("renders the terminal's own question, and only to a user who never answered it", () => {
    expect(step).toContain("`muggle brain setup --json`");
    expect(step).toContain(`\`current.rule\` is \`${BrainRule.NoSetting}\``);
    expect(step).toContain("one option per `options` entry");
    for (const { label } of SETUP_OPTIONS) expect(step).not.toContain(label);
  });

  it("accepts a public place and adds a map only on the user's yes", () => {
    expect(step).toMatch(/`--allow-public` only after the user's yes/);
    expect(step).toMatch(/`--map` only after the user's yes/);
  });
});
