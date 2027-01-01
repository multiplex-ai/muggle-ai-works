import { homedir } from "os";
import { GIT_NETWORK_PROTOCOLS } from "../documents/constants.js";
import { defaultGitRunner } from "../documents/gitRunner.js";
import { createDefaultVisibilityDeps } from "../visibility/repositoryVisibility.js";
import { REMOTE_QUERY_TIMEOUT_MS } from "./constants.js";
import type { SetupDeps } from "./types.js";

/** The real machine's edges. */
export function createDefaultSetupDeps(cwd: string = process.cwd()): SetupDeps {
  return {
    ...createDefaultVisibilityDeps(),
    cwd: cwd,
    homeDirectory: homedir(),
    canReadRemote: (url) =>
      // Run from the home folder, so the current repository's own git configuration does not apply.
      defaultGitRunner(["ls-remote", "--", url, "HEAD"], {
        cwd: homedir(),
        timeoutMs: REMOTE_QUERY_TIMEOUT_MS,
        protocols: GIT_NETWORK_PROTOCOLS,
      })?.exitCode === 0,
  };
}
