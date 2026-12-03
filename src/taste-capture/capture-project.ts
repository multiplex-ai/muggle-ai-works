/**
 * Names the Muggle Test project a captured choice belongs to.
 */

import { readLastProject } from "../../packages/mcps/src/shared/last-project.js";

const CLAUDE_WORKTREE_PATTERN = /^(.+?)[\\/]\.claude[\\/]worktrees[\\/]/;

/**
 * The project last used in a working directory, or in the repository a Claude worktree belongs to.
 * @param readProject - Reader of the last-project cache.
 */
export function resolveCaptureProjectId(cwd: string, readProject: typeof readLastProject = readLastProject): string | undefined {
  const repositoryRoot = CLAUDE_WORKTREE_PATTERN.exec(cwd)?.[1];
  const lastProject = readProject(cwd) ?? (repositoryRoot ? readProject(repositoryRoot) : null);
  return lastProject?.projectId;
}
