import { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { HOOK_HOST_ENV_VAR } from "./constants.js";

/**
 * The agent host that fired this hook.
 *
 * Codex is recognised only by the stamp its hooks manifest writes onto every
 * command: it exports CLAUDE_PLUGIN_ROOT to plugin hooks for compatibility, so
 * any inference from the environment would read it as Claude Code. Cursor is
 * recognised by the plugin root it exports.
 */
export function resolveHookHost(env: NodeJS.ProcessEnv = process.env): HostId {
  if (env[HOOK_HOST_ENV_VAR] === HostId.Codex) return HostId.Codex;
  if (env.CURSOR_PLUGIN_ROOT) return HostId.Cursor;
  return HostId.ClaudeCode;
}

/**
 * A Muggle skill invocation spelled the way this host takes it.
 *
 * Claude Code and Cursor run the slash command as given. Codex has no slash
 * commands for plugin skills — it invokes them by `$` mention of the plugin's
 * namespaced skill name.
 *
 * Output shape: `skillInvocation("/muggle-do", HostId.Codex)` → `"$muggle:muggle-do"`
 */
export function skillInvocation(slashCommand: string, host: HostId): string {
  if (host !== HostId.Codex) return slashCommand;
  return `$muggle:${slashCommand.replace(/^\/(?:muggle:)?/, "")}`;
}
