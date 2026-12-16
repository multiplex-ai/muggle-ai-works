import { existsSync } from "fs";
import { homedir } from "os";
import path from "path";

import {
  GROK_HOME_DEFAULT_SEGMENTS,
  GROK_HOME_ENV_VAR,
  HOST_CATALOG,
  MCP_HOST_ENV_VAR,
  MUGGLE_SERVER_ARGS,
  MUGGLE_SERVER_COMMAND,
  VIBE_HOME_DEFAULT_SEGMENTS,
  VIBE_HOME_ENV_VAR,
} from "./constants.js";
import { GuardrailDelivery, HostConfigBase, HostTier, KnowledgeDelivery } from "./types.js";
import type { HostId, IHostCatalogEntry, IHostPathEnvironment, IMuggleServerCommand } from "./types.js";

/**
 * The catalog entry for a host id.
 * @returns The entry, or undefined for an id the catalog does not list (including `unknown`).
 */
export function findHostEntry (hostId: string): IHostCatalogEntry | undefined {
  return HOST_CATALOG.find((entry) => entry.id === hostId);
}

/**
 * What a harness gets from Works, derived from its catalog entry: Full needs native skills and blocking
 * guardrails, Guided needs native skills or rules, and everything else reaches Works through its tool server.
 */
export function resolveHostTier (entry: IHostCatalogEntry): HostTier {
  const hasLoadedKnowledge = entry.knowledgeDelivery !== KnowledgeDelivery.ServedSkills;
  if (entry.knowledgeDelivery === KnowledgeDelivery.NativeSkills
    && entry.guardrailDelivery === GuardrailDelivery.BlockingHooks) {
    return HostTier.Full;
  }
  return hasLoadedKnowledge ? HostTier.Guided : HostTier.ToolsFirst;
}

/** The platform facts of the running process. */
export function currentHostPathEnvironment (): IHostPathEnvironment {
  return { homeDirectory: homedir(), platform: process.platform, env: process.env };
}

/**
 * Absolute directory a config base names on this platform.
 *
 * Output shape: `HostConfigBase.VsCodeUser` on win32 → `C:\Users\me\AppData\Roaming\Code\User`
 */
export function resolveHostConfigBase (base: HostConfigBase, pathEnvironment: IHostPathEnvironment): string {
  const { homeDirectory, platform, env } = pathEnvironment;
  const xdgConfigDirectory = env.XDG_CONFIG_HOME || path.join(homeDirectory, ".config");
  switch (base) {
    case HostConfigBase.Home:
      return homeDirectory;
    case HostConfigBase.XdgConfig:
      return xdgConfigDirectory;
    case HostConfigBase.AppData:
      if (platform === "win32") return env.APPDATA || path.join(homeDirectory, "AppData", "Roaming");
      if (platform === "darwin") return path.join(homeDirectory, "Library", "Application Support");
      return xdgConfigDirectory;
    case HostConfigBase.VsCodeUser:
      return path.join(resolveHostConfigBase(HostConfigBase.AppData, pathEnvironment), "Code", "User");
    case HostConfigBase.VibeHome:
      return env[VIBE_HOME_ENV_VAR] || path.join(homeDirectory, ...VIBE_HOME_DEFAULT_SEGMENTS);
    case HostConfigBase.GrokHome:
      return env[GROK_HOME_ENV_VAR] || path.join(homeDirectory, ...GROK_HOME_DEFAULT_SEGMENTS);
  }
}

/**
 * Absolute path of the config file Works writes for a harness.
 * @returns The path, or undefined when the harness takes Works through its plugin system.
 */
export function resolveHostConfigPath (entry: IHostCatalogEntry, pathEnvironment: IHostPathEnvironment): string | undefined {
  if (!entry.configFile) return undefined;
  return path.join(resolveHostConfigBase(entry.configFile.base, pathEnvironment), ...entry.configFile.relativeSegments);
}

/**
 * The catalog's harnesses installed on this machine, judged by each one's detection directory.
 * @param isPresent - Existence probe; defaults to the file system.
 */
export function detectInstalledHosts (
  pathEnvironment: IHostPathEnvironment,
  isPresent: (absolutePath: string) => boolean = existsSync,
): IHostCatalogEntry[] {
  return HOST_CATALOG.filter((entry) => {
    const detectionDirectory = path.join(
      resolveHostConfigBase(entry.detectionBase, pathEnvironment),
      ...entry.detectionSegments,
    );
    return isPresent(detectionDirectory);
  });
}

/** The command a harness runs to start Works, stamped with the harness's id. */
export function buildMuggleServerCommand (hostId: HostId): IMuggleServerCommand {
  return {
    command: MUGGLE_SERVER_COMMAND,
    args: MUGGLE_SERVER_ARGS,
    env: { [MCP_HOST_ENV_VAR]: hostId },
  };
}
