/** A Works skill the MCP server serves to harnesses that do not load skill files. */
export interface IServedSkill {
  name: string;
  description: string;
  /** Absolute directory holding the skill's SKILL.md; its relative links resolve from here. */
  skillDirectory: string;
}

/** A served skill as MCP prompts/list advertises it. */
export interface IListedSkillPrompt {
  name: string;
  description: string;
}

/** A served skill as MCP resources/list advertises it. */
export interface IListedSkillResource extends IListedSkillPrompt {
  uri: string;
  mimeType: string;
}

/** A served skill's resources/read contents. */
export interface ISkillResourceContents {
  uri: string;
  mimeType: string;
  text: string;
}

/** A skill's instructions as served: SKILL.md prefixed with where its relative links resolve. */
export interface IServedSkillText {
  name: string;
  text: string;
}
