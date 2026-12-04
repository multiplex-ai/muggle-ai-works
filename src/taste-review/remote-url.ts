/**
 * Reads the host and repository path out of a git remote URL.
 */

import { REPOSITORY_PATH_PATTERN, SCHEME_REMOTE_PATTERN, SCP_REMOTE_PATTERN } from "./constants.js";

/**
 * Host and path of a remote; undefined for a local path or a URL naming no `group/name`.
 *
 * Output shape: `{ host: "github.com", path: "octo/app" }`
 */
export function parseRemoteUrl(remoteUrl: string): { host: string; path: string } | undefined {
  const trimmedUrl = remoteUrl.trim();
  const remoteMatch = SCHEME_REMOTE_PATTERN.exec(trimmedUrl) ?? SCP_REMOTE_PATTERN.exec(trimmedUrl);
  if (!remoteMatch) return undefined;
  const repositoryPath = remoteMatch[2].replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  if (!REPOSITORY_PATH_PATTERN.test(repositoryPath)) return undefined;
  return { host: remoteMatch[1].toLowerCase(), path: repositoryPath };
}
