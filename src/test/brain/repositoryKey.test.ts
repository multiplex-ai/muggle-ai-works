import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, realpathSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { findWorkingTreeRoot, resolveRepositoryKey } from "../../brain/setting/repositoryKey.js";

const git = (args: string[], cwd: string): void => {
  execFileSync("git", args, { cwd: cwd, stdio: "ignore", windowsHide: true });
};

describe("resolveRepositoryKey", () => {
  let mainTree: string;
  let linkedTree: string;

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), "muggle-brain-key-"));
    mainTree = join(root, "main");
    linkedTree = join(root, "linked");
    mkdirSync(mainTree);
    git(["init", "-q", "-b", "main"], mainTree);
    git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"], mainTree);
    git(["worktree", "add", "-q", "-b", "feature", linkedTree], mainTree);
    mkdirSync(join(linkedTree, "src", "deep"), { recursive: true });
  });

  it.each([
    "git@github.com:acme/web.git",
    "git@github.com:/acme/web.git",
    "github.com:acme/web.git",
    "https://github.com/Acme/Web",
    "https://sam:s3cret@github.com/acme/web.git",
    "ssh://git@github.com:22/acme/web.git",
    "ssh://git@ssh.github.com:443/acme/web.git",
  ])("is the same from every worktree and for every spelling of origin: %s", (origin) => {
    git(["remote", "add", "origin", origin], mainTree);
    expect(resolveRepositoryKey(mainTree)).toBe("github.com/acme/web");
    expect(resolveRepositoryKey(join(linkedTree, "src", "deep"))).toBe("github.com/acme/web");
  });

  it("asks git when its config rewrites the URL", () => {
    git(["remote", "add", "origin", "work:web.git"], mainTree);
    git(["config", "url.https://github.com/acme/.insteadOf", "work:"], mainTree);
    expect(resolveRepositoryKey(linkedTree)).toBe("github.com/acme/web");
  });

  it("falls back to the main working tree without an origin", () => {
    const expected = realpathSync.native(mainTree);
    expect(resolveRepositoryKey(mainTree)).toBe(expected);
    expect(resolveRepositoryKey(join(linkedTree, "src"))).toBe(expected);
  });

  it("never carries a credential from an origin it cannot read", () => {
    git(["remote", "add", "origin", "https://sam:s3cret@"], mainTree);
    expect(resolveRepositoryKey(mainTree)).toBe(realpathSync.native(mainTree));
  });

  it("is undefined outside a repository", () => {
    const outside = mkdtempSync(join(tmpdir(), "muggle-brain-outside-"));
    expect(resolveRepositoryKey(outside)).toBeUndefined();
    expect(findWorkingTreeRoot(outside)).toBeUndefined();
  });

  it("finds the root of the working tree it stands in", () => {
    expect(findWorkingTreeRoot(join(linkedTree, "src", "deep"))).toBe(linkedTree);
  });
});
