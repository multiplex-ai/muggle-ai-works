/** Where the plugin's definitions sit, and the routing eval's data layout. */

import { fileURLToPath } from "node:url";

/** The plugin's agent definitions. */
export const PLUGIN_AGENTS_DIR = fileURLToPath(new URL("../../../plugin/agents/", import.meta.url));

/** The plugin's skill directories. */
export const PLUGIN_SKILLS_DIR = fileURLToPath(new URL("../../../plugin/skills/", import.meta.url));

/** The routing eval set in a brain checkout, as path segments. */
export const ROUTING_EVAL_SET_BRAIN_SUBPATH = ["eval", "skill-routing-eval", "eval-set.json"];

/** The `expected_skill` of a query no skill should answer. */
export const NO_SKILL_LABEL = "none";

/** A key starting with this is a note to the reader, in any file. */
export const COMMENT_KEY_PREFIX = "_";

/** Expectations holding regex sources. */
export const REGEX_EXPECTATION_KEYS = ["outputMatches", "outputNotMatches"] as const;

/** The tool that only Claude calls: a Codex run reads files through its shell. */
export const CLAUDE_ONLY_READ_TOOL = "Read";
