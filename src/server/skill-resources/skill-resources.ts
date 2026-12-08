import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

import type { IMcpTool } from "../../../packages/mcps/src/index.js";
import { getWorksPackageRoot } from "../docs-resources/docs-resources.js";
import {
  SKILL_FILE_NAME,
  SKILL_GET_TOOL_NAME,
  SKILL_RESOURCE_URI_PREFIX,
  SKILLS_PACKAGE_RELATIVE_SEGMENTS,
  USER_INVOKED_ONLY_FRONTMATTER_KEY,
} from "./constants.js";
import type { IListedSkillPrompt, IListedSkillResource, IServedSkill, IServedSkillText, ISkillResourceContents } from "./types.js";

/** Top-level `key: value` pairs of a SKILL.md frontmatter block; quoted values are unquoted. */
function readFrontmatter (skillFileText: string): Map<string, string> {
  const frontmatterMatch = skillFileText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const frontmatter = new Map<string, string>();
  for (const line of frontmatterMatch?.[1].split(/\r?\n/) ?? []) {
    const keyValueMatch = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!keyValueMatch) continue;
    const rawValue = keyValueMatch[2].trim();
    frontmatter.set(keyValueMatch[1], rawValue.startsWith("\"") ? (JSON.parse(rawValue) as string) : rawValue);
  }
  return frontmatter;
}

/**
 * The skills a harness may invoke on its own, read from a skills directory: every `<dir>/SKILL.md` whose
 * frontmatter does not mark it user-typed only.
 *
 * Output shape: `[{ name: "muggle-test", description: "Change-driven E2E…", skillDirectory: "/…/plugin/skills/muggle-test" }]`
 */
export function listServedSkills (skillsDirectory: string = path.join(getWorksPackageRoot(), ...SKILLS_PACKAGE_RELATIVE_SEGMENTS)): IServedSkill[] {
  return readdirSync(skillsDirectory, { withFileTypes: true })
    .filter((directoryEntry) => directoryEntry.isDirectory())
    .map((directoryEntry) => path.join(skillsDirectory, directoryEntry.name))
    .filter((skillDirectory) => existsSync(path.join(skillDirectory, SKILL_FILE_NAME)))
    .flatMap((skillDirectory): IServedSkill[] => {
      const frontmatter = readFrontmatter(readFileSync(path.join(skillDirectory, SKILL_FILE_NAME), "utf-8"));
      const name = frontmatter.get("name");
      if (!name || frontmatter.get(USER_INVOKED_ONLY_FRONTMATTER_KEY) === "true") return [];
      return [{ name: name, description: frontmatter.get("description") ?? "", skillDirectory: skillDirectory }];
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

/**
 * One skill's instructions, prefixed with the directory its relative links resolve from.
 * @returns undefined when no served skill has that name.
 */
export function readServedSkill (skillName: string, servedSkills: IServedSkill[] = listServedSkills()): IServedSkillText | undefined {
  const servedSkill = servedSkills.find((candidate) => candidate.name === skillName);
  if (!servedSkill) return undefined;
  const skillFileText = readFileSync(path.join(servedSkill.skillDirectory, SKILL_FILE_NAME), "utf-8");
  const locationNote = `Skill directory: ${servedSkill.skillDirectory}\nRelative links below resolve from that directory; open them with your file tools when a step points to one.\n\n`;
  return { name: servedSkill.name, text: `${locationNote}${skillFileText}` };
}

/** MCP prompts/list entries, one per served skill. */
export function listSkillPrompts (): IListedSkillPrompt[] {
  return listServedSkills().map((servedSkill) => ({ name: servedSkill.name, description: servedSkill.description }));
}

/** MCP resources/list entries, one per served skill. */
export function listSkillResources (): IListedSkillResource[] {
  return listServedSkills().map((servedSkill) => ({
    uri: `${SKILL_RESOURCE_URI_PREFIX}${servedSkill.name}`,
    name: servedSkill.name,
    description: servedSkill.description,
    mimeType: "text/markdown",
  }));
}

/**
 * A skill resource's contents.
 * @returns undefined when the URI is not a served skill's.
 */
export function readSkillResource (uri: string): ISkillResourceContents | undefined {
  if (!uri.startsWith(SKILL_RESOURCE_URI_PREFIX)) return undefined;
  const servedSkillText = readServedSkill(uri.slice(SKILL_RESOURCE_URI_PREFIX.length));
  return servedSkillText ? { uri: uri, mimeType: "text/markdown", text: servedSkillText.text } : undefined;
}

const SkillGetInputSchema = z.object({
  name: z.string().optional().describe("Skill name, e.g. muggle-test. Omit to list every skill with its description."),
});

/** The tool that hands any MCP client a Works skill's instructions, or the skill list. */
export function createSkillGetTool (): IMcpTool {
  return {
    name: SKILL_GET_TOOL_NAME,
    description: "Get a Muggle Works skill's step-by-step instructions (muggle-test, muggle-test-feature-local, muggle-do, muggle-pr-visual-walkthrough, …). Call without a name to list every skill and when to use it; open the one that fits before testing, then follow it.",
    inputSchema: SkillGetInputSchema,
    requiresAuth: false,
    execute: ({ input }) => {
      const { name } = SkillGetInputSchema.parse(input);
      if (!name) {
        return Promise.resolve({ content: JSON.stringify(listSkillPrompts(), null, 2) });
      }
      const servedSkillText = readServedSkill(name);
      if (!servedSkillText) {
        return Promise.resolve({ content: `No skill named "${name}". Call ${SKILL_GET_TOOL_NAME} without a name to list them.`, isError: true });
      }
      return Promise.resolve({ content: servedSkillText.text });
    },
  };
}
