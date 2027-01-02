import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { GIT_PROBE_TIMEOUT_MS } from "../constants.js";
import type { GitCheckoutFacts, GitProbe } from "../types.js";

function gitOutput(cwd: string, gitArguments: string[]): string | null {
  try {
    const output = execFileSync("git", ["-C", cwd, ...gitArguments], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: GIT_PROBE_TIMEOUT_MS,
      windowsHide: true,
    });
    return output.trim() || null;
  } catch {
    return null;
  }
}

/** Reads a checkout's origin, branch and head with the `git` on PATH; it only reads, never changes a checkout. */
export const localGitProbe: GitProbe = {
  factsOf(cwd: string): GitCheckoutFacts {
    if (cwd === "" || !existsSync(cwd)) return { repositoryUrl: null, branch: null, headCommit: null };
    return {
      repositoryUrl: gitOutput(cwd, ["remote", "get-url", "origin"]),
      branch: gitOutput(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
      headCommit: gitOutput(cwd, ["rev-parse", "HEAD"]),
    };
  },
  hasCommit(cwd: string, commit: string): boolean {
    return gitOutput(cwd, ["cat-file", "-t", commit]) === "commit";
  },
};

/** One spelling of a repository URL, so `git@host:owner/repo.git` and `https://host/owner/repo` compare equal. */
export function normalizeRepositoryUrl(repositoryUrl: string): string {
  const scpStyle = repositoryUrl.match(/^[^@/]+@([^:]+):(.+)$/);
  const httpsUrl = scpStyle === null ? repositoryUrl : `https://${scpStyle[1]}/${scpStyle[2]}`;
  return httpsUrl
    .replace(/^[a-z+]+:\/\/(?:[^@/]+@)?/i, "https://")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}
