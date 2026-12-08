/**
 * Finds the repositories the user has worked in with a coding agent on this machine, from the working
 * directories their session transcripts name.
 */

import { existsSync } from "fs";
import { dirname } from "path";
import { repositoryRootOfWorktree } from "../taste-capture/capture-project.js";
import { listUnreadTranscripts } from "../taste-capture/transcript-discovery.js";
import { readTranscriptChunk } from "../taste-capture/transcript-reader.js";
import {
  GITHUB_HOST,
  GITLAB_HOST,
  PROVIDER_COMMAND_TIMEOUT_MS,
  TRANSCRIPT_HEAD_BYTES,
  TRANSCRIPTS_TRIED_PER_PROJECT,
} from "./constants.js";
import { parseRemoteUrl } from "./remote-url.js";
import { ReviewProviderKind, type ReviewDeps, type ReviewRepository } from "./types.js";

function workingDirectoryInLine(lineText: string): string | undefined {
  try {
    const entry = JSON.parse(lineText) as { cwd?: unknown } | null;
    return typeof entry?.cwd === "string" ? entry.cwd : undefined;
  } catch {
    return undefined;
  }
}

function workingDirectoryOf(transcriptPath: string): string | undefined {
  try {
    for (const { lineText } of readTranscriptChunk(transcriptPath, 0, TRANSCRIPT_HEAD_BYTES).lines) {
      const cwd = workingDirectoryInLine(lineText);
      if (cwd !== undefined) return cwd;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

// One working directory per transcript project, most recently active first.
function workingDirectories(claudeProjectsDir: string, runDir: string): string[] {
  const transcriptsByProject = new Map<string, string[]>();
  // A zero opt-in time and no positions lists every session transcript.
  for (const { transcriptPath } of listUnreadTranscripts(claudeProjectsDir, runDir, 0, {}).reverse()) {
    const projectDirectory = dirname(transcriptPath);
    transcriptsByProject.set(projectDirectory, [...(transcriptsByProject.get(projectDirectory) ?? []), transcriptPath]);
  }
  return [...transcriptsByProject.values()].flatMap((transcriptPaths) => {
    for (const transcriptPath of transcriptPaths.slice(0, TRANSCRIPTS_TRIED_PER_PROJECT)) {
      const cwd = workingDirectoryOf(transcriptPath);
      if (cwd !== undefined) return [cwd];
    }
    return [];
  });
}

function providerKindOf(
  deps: ReviewDeps,
  host: string,
  kindsByHost: Map<string, ReviewProviderKind | undefined>,
): ReviewProviderKind | undefined {
  if (host === GITHUB_HOST) return ReviewProviderKind.GitHub;
  if (host === GITLAB_HOST) return ReviewProviderKind.GitLab;
  if (!kindsByHost.has(host)) {
    // A self-hosted GitLab is one `glab` is signed in to.
    const outcome = deps.runCommand("glab", ["auth", "status", "--hostname", host], { timeoutMs: PROVIDER_COMMAND_TIMEOUT_MS });
    kindsByHost.set(host, outcome?.exitCode === 0 ? ReviewProviderKind.GitLab : undefined);
  }
  return kindsByHost.get(host);
}

function originOf(deps: ReviewDeps, cwd: string): { host: string; path: string } | undefined {
  // A removed worktree still names the repository it belonged to.
  const directory = [cwd, repositoryRootOfWorktree(cwd)].find((candidate) => candidate !== undefined && existsSync(candidate));
  if (directory === undefined) return undefined;
  const outcome = deps.runCommand("git", ["-C", directory, "remote", "get-url", "origin"], { timeoutMs: PROVIDER_COMMAND_TIMEOUT_MS });
  return outcome?.exitCode === 0 ? parseRemoteUrl(outcome.stdout) : undefined;
}

/** What names one repository across lookups. */
export function repositoryKeyOf(repository: ReviewRepository): string {
  return `${repository.host}/${repository.path}`.toLowerCase();
}

/**
 * Repositories with a GitHub or GitLab origin, most recently worked in first. Stops at `deadlineMs` with
 * those found so far.
 * @param runDir - Capture's own working directory, whose sessions are left out.
 */
export function discoverRepositories(deps: ReviewDeps, runDir: string, deadlineMs: number): ReviewRepository[] {
  const repositories = new Map<string, ReviewRepository>();
  const kindsByHost = new Map<string, ReviewProviderKind | undefined>();
  for (const cwd of workingDirectories(deps.claudeProjectsDir, runDir)) {
    if (deps.nowMs() >= deadlineMs) break;
    const origin = originOf(deps, cwd);
    const providerKind = origin && providerKindOf(deps, origin.host, kindsByHost);
    if (!origin || !providerKind) continue;
    const found: ReviewRepository = { providerKind: providerKind, host: origin.host, path: origin.path };
    const known = repositories.get(repositoryKeyOf(found)) ?? found;
    const projectId = known.projectId ?? deps.resolveProjectId(cwd);
    repositories.set(repositoryKeyOf(found), { ...known, ...(projectId ? { projectId: projectId } : {}) });
  }
  return [...repositories.values()];
}
