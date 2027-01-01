import type { CommandRunner } from "../types.js";
import { AUTHORED_PULL_REQUEST_LIMIT } from "./constants.js";
import type { AuthoredPullRequest } from "./types.js";

interface SearchedPullRequest {
  repository?: { nameWithOwner?: unknown };
  number?: unknown;
  url?: unknown;
  updatedAt?: unknown;
}

/**
 * Every open pull request the signed-in GitHub user authored, through their own
 * `gh` sign-in; null when `gh` could not list them.
 *
 * Output shape: `[{ repo: "o/r", number: 7, url: "https://github.com/o/r/pull/7", updatedAt: "2026-12-29T10:00:00Z" }]`
 */
export function listAuthoredOpenPullRequests(runCommand: CommandRunner): AuthoredPullRequest[] | null {
  const listed = runCommand("gh", [
    "search",
    "prs",
    "--author",
    "@me",
    "--state",
    "open",
    "--limit",
    String(AUTHORED_PULL_REQUEST_LIMIT),
    "--json",
    "repository,number,url,updatedAt",
  ]);
  if (!listed || listed.exitCode !== 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(listed.stdout);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  return (parsed as SearchedPullRequest[]).flatMap((searched) => {
    const repo = searched.repository?.nameWithOwner;
    if (typeof repo !== "string" || typeof searched.number !== "number" || typeof searched.url !== "string") return [];
    return [
      {
        repo: repo,
        number: searched.number,
        url: searched.url,
        ...(typeof searched.updatedAt === "string" ? { updatedAt: searched.updatedAt } : {}),
      },
    ];
  });
}

/** The branch a pull request merges into, or undefined when `gh` could not say. */
export function readPullRequestBaseBranch(runCommand: CommandRunner, repo: string, number: number): string | undefined {
  const viewed = runCommand("gh", ["pr", "view", String(number), "--repo", repo, "--json", "baseRefName", "-q", ".baseRefName"]);
  const baseBranch = viewed?.exitCode === 0 ? viewed.stdout.trim() : "";
  return baseBranch === "" ? undefined : baseBranch;
}
