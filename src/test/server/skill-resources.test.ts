import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";

import { SKILL_GET_TOOL_NAME, SKILL_RESOURCE_URI_PREFIX } from "../../server/skill-resources/constants.js";
import {
  createSkillGetTool,
  listServedSkills,
  listSkillResources,
  readServedSkill,
  readSkillResource,
} from "../../server/skill-resources/skill-resources.js";

const skillsDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../plugin/skills");
const aliasNames = (JSON.parse(readFileSync(path.join(skillsDirectory, "_aliases.json"), "utf-8")) as { aliases: string[]; }).aliases;

describe("listServedSkills", () => {
  const servedNames = listServedSkills(skillsDirectory).map((servedSkill) => servedSkill.name);

  it("serves every model-invocable skill with its description", () => {
    expect(servedNames).toEqual(expect.arrayContaining(["muggle-test", "muggle-do", "muggle-test-feature-local", "muggle-pr-visual-walkthrough"]));
    expect(listServedSkills(skillsDirectory).every((servedSkill) => servedSkill.description.length > 0)).toBe(true);
  });

  it("leaves out the user-typed aliases", () => {
    expect(aliasNames.length).toBeGreaterThan(0);
    for (const aliasName of aliasNames) expect(servedNames).not.toContain(aliasName);
  });

  it("covers every skill directory that is not an alias", () => {
    const skillDirectoryNames = readdirSync(skillsDirectory, { withFileTypes: true })
      .filter((directoryEntry) => directoryEntry.isDirectory() && existsSync(path.join(skillsDirectory, directoryEntry.name, "SKILL.md")))
      .map((directoryEntry) => directoryEntry.name)
      .filter((directoryName) => !aliasNames.includes(directoryName));
    expect([...servedNames].sort()).toEqual([...skillDirectoryNames].sort());
  });
});

describe("readServedSkill", () => {
  it("prefixes the skill with the directory its links resolve from", () => {
    const servedSkillText = readServedSkill("muggle-test", listServedSkills(skillsDirectory));
    expect(servedSkillText?.text).toMatch(/^Skill directory: .*muggle-test\n/);
    expect(servedSkillText?.text).toContain("name: muggle-test");
  });

  it("returns undefined for an unknown skill", () => {
    expect(readServedSkill("nope", listServedSkills(skillsDirectory))).toBeUndefined();
  });
});

describe("skill resources", () => {
  it("lists and reads skills under the skills URI prefix", () => {
    const muggleTestUri = `${SKILL_RESOURCE_URI_PREFIX}muggle-test`;
    expect(listSkillResources().map((skillResource) => skillResource.uri)).toContain(muggleTestUri);
    expect(readSkillResource(muggleTestUri)?.text).toContain("name: muggle-test");
    expect(readSkillResource("muggle://docs/agents")).toBeUndefined();
  });
});

describe(SKILL_GET_TOOL_NAME, () => {
  const skillGetTool = createSkillGetTool();

  it("lists skills when called without a name", async () => {
    const listing = await skillGetTool.execute({ input: {}, correlationId: "c" });
    expect(JSON.parse(listing.content).map((skill: { name: string; }) => skill.name)).toContain("muggle-do");
  });

  it("returns a skill's instructions by name", async () => {
    const skillResult = await skillGetTool.execute({ input: { name: "muggle-do" }, correlationId: "c" });
    expect(skillResult.isError).toBeFalsy();
    expect(skillResult.content).toContain("name: muggle-do");
  });

  it("errors on an unknown name and points at the listing", async () => {
    const skillResult = await skillGetTool.execute({ input: { name: "nope" }, correlationId: "c" });
    expect(skillResult.isError).toBe(true);
    expect(skillResult.content).toContain(SKILL_GET_TOOL_NAME);
  });
});
