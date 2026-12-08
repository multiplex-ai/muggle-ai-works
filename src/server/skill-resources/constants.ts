/** Path segments of the skills directory below the `@muggleai/works` package root. */
export const SKILLS_PACKAGE_RELATIVE_SEGMENTS: readonly string[] = ["plugin", "skills"];

/** The file that defines a skill inside its directory. */
export const SKILL_FILE_NAME = "SKILL.md";

/** Resource URI prefix of a served skill: `muggle://skills/<name>`. */
export const SKILL_RESOURCE_URI_PREFIX = "muggle://skills/";

/** Name of the tool that returns a skill's instructions, or the skill list when called without a name. */
export const SKILL_GET_TOOL_NAME = "muggle-local-skill-get";

/** Frontmatter flag that marks a skill as user-typed only (the short aliases); such skills are not served. */
export const USER_INVOKED_ONLY_FRONTMATTER_KEY = "disable-model-invocation";
