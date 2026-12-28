import { fileURLToPath } from "url";
import { SKILL_NAMES } from "../../codex/support/skills.js";
import type { HostSpecificToken } from "./types.js";

/** The plugin tree whose skills and agents ship to every host. */
export const PLUGIN_DIR = fileURLToPath(new URL("../../../../plugin", import.meta.url));

/** The files allowed to name host tools: the map from neutral terms to each host's, relative to the plugin directory. */
export const HOST_MAPPING_FILES = ["skills/_shared/host-tool-equivalents.md"];

/** Authoring notes for contributors working in Claude Code, read by no host at run time. */
export const AUTHORING_NOTES_FILE_NAME = "CLAUDE.md";

const SKILL_NAME_ALTERNATION = [...SKILL_NAMES].sort((a, b) => b.length - a.length).join("|");

/**
 * Host-specific spellings skills must leave to host-tool-equivalents.md. A slash before a skill name is a
 * Claude Code command; `sign-body.sh --command /muggle-do` is exempt because it is the published signature label,
 * and the bare name `muggle` followed by a placeholder or `other:` (`/muggle <n>`, `/muggle <id> <n>`, `/muggle other: <text>`) is exempt because it is a reply typed on a PR.
 */
export const HOST_SPECIFIC_TOKENS: HostSpecificToken[] = [
  {
    label: "slash command",
    pattern: new RegExp(String.raw`(?<![\w.\/~-])(?<!--command )\/(?:muggle:)?(?:${SKILL_NAME_ALTERNATION})(?![\w-])(?!(?<=\/muggle)\s+(?:<\w+>|other:))`),
    neutralTerm: "the bare skill name, e.g. `muggle-test`",
  },
  { label: "Codex skill mention", pattern: /\$muggle:/, neutralTerm: "the bare skill name" },
  { label: "AskUserQuestion", pattern: /AskUserQuestion|request_user_input/, neutralTerm: "the question tool" },
  { label: "Skill tool", pattern: /\bSkill`? tool/, neutralTerm: "invoke the `<skill>` skill" },
  { label: "task list tool", pattern: /TodoWrite|update_plan/, neutralTerm: "the session task list" },
  { label: "session id variable", pattern: /CLAUDE_CODE_SESSION_ID|CODEX_SESSION_ID/, neutralTerm: "this session's id" },
  { label: "agent dispatch tool", pattern: /subagent_type|\bAgent`? tool|spawn_agent/, neutralTerm: "dispatch the `<agent>` agent" },
  { label: "background flag", pattern: /run_in_background/, neutralTerm: "in the background" },
  { label: "scheduler tool", pattern: /\bCron(?:Create|List|Delete)\b|(?<![\w./-])\/loop\b/, neutralTerm: "the host's scheduler" },
  { label: "plugin reload command", pattern: /\/reload-plugins/, neutralTerm: "reload the plugin" },
  { label: "shell tool name", pattern: /`Bash` tool|\bMonitor` tool/, neutralTerm: "a shell command" },
];
