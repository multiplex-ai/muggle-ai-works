import { homedir } from "os";
import { getCallerCredentialsAsync } from "../../packages/mcps/src/shared/auth.js";
import { getConfig } from "../../packages/mcps/src/shared/config.js";
import { getDataDir } from "../../packages/mcps/src/shared/data-dir.js";
import { createArchiveClient } from "./archive/archive-client.js";
import { localGitProbe } from "./machine/git-probe.js";
import { sessionHubPathsFor } from "./paths.js";
import type { SessionHubDeps } from "./types.js";

/** This machine's Session Hub surroundings: its harness stores, the signed-in account's archive, and local git. */
export async function createDefaultSessionHubDeps(env: NodeJS.ProcessEnv = process.env): Promise<SessionHubDeps> {
  return {
    paths: sessionHubPathsFor({ env: env, homeDir: homedir(), muggleDataDir: getDataDir() }),
    archive: createArchiveClient(getConfig().e2e.promptServiceBaseUrl, await getCallerCredentialsAsync()),
    git: localGitProbe,
    nowMs: () => Date.now(),
  };
}
