import { HostId } from "../../packages/mcps/src/shared/hosts/types.js";
import { WatchQosHost } from "./types.js";

/** The telemetry host for a hook host: Codex as itself, Claude Code and Cursor (which runs Claude Code's plugin hooks) as Claude Code. */
export function watchQosHostOfHookHost(host: HostId): WatchQosHost {
  return host === HostId.Codex ? WatchQosHost.Codex : WatchQosHost.ClaudeCode;
}
