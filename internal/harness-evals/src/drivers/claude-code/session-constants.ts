/** Claude Code's executable. */
export const CLAUDE_CODE_EXECUTABLE = "claude";

/** Flags after `-p <prompt>`: newline-delimited JSON events, with every assistant message and tool call in them. */
export const CLAUDE_CODE_HEADLESS_FLAGS: readonly string[] = ["--output-format", "stream-json", "--verbose"];

/** The result subtype a session that spent its `--max-turns` ends on. */
export const CLAUDE_CODE_TURN_CAP_SUBTYPE = "error_max_turns";

/** Claude Code's skill tool, whose `skill` argument names the skill it opens. */
export const CLAUDE_CODE_SKILL_TOOL = "Skill";

/** Claude Code's file-read tool; reading a skill's SKILL.md opens that skill. */
export const CLAUDE_CODE_READ_TOOL = "Read";

/** A SKILL.md path, slashes normalized; the capture is the skill's directory. */
export const CLAUDE_CODE_SKILL_FILE_PATTERN = /\/skills\/([^/]+)\/SKILL\.md/;
