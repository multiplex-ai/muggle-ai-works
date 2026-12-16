/** Argument of the skill lookup tool that names the skill. */
export const SKILL_GET_NAME_ARGUMENT_KEY = "name";

/** Placeholder in a validator's listed-server pattern that stands for the escaped server name. */
export const LISTED_SERVER_PLACEHOLDER = "{server}";

/**
 * Matches a server name standing alone on an `mcp list` line (`✓ muggle: muggle serve`, `• muggle  stdio`),
 * never inside a path or a longer name.
 */
export const STANDALONE_SERVER_NAME_PATTERN = `(?:^|[^\\w./\\\\-])${LISTED_SERVER_PLACEHOLDER}(?=:|\\s|$)`;
