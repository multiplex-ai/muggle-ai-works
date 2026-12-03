import { describe, expect, it } from "vitest";
import { join, resolve } from "path";
import { resolveCaptureProjectId } from "../../taste-capture/capture-project.js";

const repositoryRoot = resolve("/work/app");
const projectsByDirectory: Record<string, string> = { [repositoryRoot]: "project-root" };
const readProject = (cwd: string) =>
  projectsByDirectory[cwd] ? { projectId: projectsByDirectory[cwd], projectUrl: "", projectName: "", savedAt: "" } : null;

describe("resolveCaptureProjectId", () => {
  it("uses the project last used in the directory", () => {
    expect(resolveCaptureProjectId(repositoryRoot, readProject)).toBe("project-root");
  });

  it("falls back to the repository of a Claude worktree", () => {
    const worktreeDirectory = join(repositoryRoot, ".claude", "worktrees", "feature", "src");

    expect(resolveCaptureProjectId(worktreeDirectory, readProject)).toBe("project-root");
  });

  it("names no project for an unknown directory", () => {
    expect(resolveCaptureProjectId(resolve("/work/other"), readProject)).toBeUndefined();
  });
});
