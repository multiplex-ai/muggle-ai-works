import { execFileSync } from "child_process";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { localGitProbe, normalizeRepositoryUrl } from "../../session-hub/machine/git-probe.js";

describe("normalizeRepositoryUrl", () => {
  it.each([
    "git@github.com:Example-Org/sample-repo.git",
    "https://github.com/example-org/sample-repo.git",
    "https://user@github.com/example-org/sample-repo/",
    "ssh://git@github.com/example-org/sample-repo",
  ])("spells %s one way", (repositoryUrl) => {
    expect(normalizeRepositoryUrl(repositoryUrl)).toBe("https://github.com/example-org/sample-repo");
  });
});

describe("localGitProbe", () => {
  it("reads a checkout's origin, branch and head, and whether it holds a commit", () => {
    const checkoutDir = mkdtempSync(join(tmpdir(), "session-hub-git-"));
    const git = (...gitArguments: string[]) => execFileSync("git", ["-C", checkoutDir, ...gitArguments], { encoding: "utf8", windowsHide: true }).trim();
    git("init", "-q", "-b", "feature/sample");
    git("remote", "add", "origin", "https://github.com/example-org/sample-repo.git");
    git("-c", "user.name=Sample", "-c", "user.email=sample@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "sample");
    const headCommit = git("rev-parse", "HEAD");

    expect(localGitProbe.factsOf(checkoutDir)).toEqual({ repositoryUrl: "https://github.com/example-org/sample-repo.git", branch: "feature/sample", headCommit: headCommit });
    expect(localGitProbe.hasCommit(checkoutDir, headCommit)).toBe(true);
    expect(localGitProbe.hasCommit(checkoutDir, "0".repeat(40))).toBe(false);
  });

  it("reports nothing for a folder that does not exist", () => {
    expect(localGitProbe.factsOf(join(tmpdir(), "session-hub-missing-folder"))).toEqual({ repositoryUrl: null, branch: null, headCommit: null });
  });
});
