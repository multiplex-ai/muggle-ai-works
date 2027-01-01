import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveIsolationRoots } from "../../service-isolation/allowed-roots.js";
import * as guardedFs from "../../service-isolation/guarded-fs.js";
import { assertPathAllowed, isPathGuardActive, resolveRealPath, withPathGuard } from "../../service-isolation/path-guard.js";
import { PathOutsideRootsError } from "../../service-isolation/path-outside-roots-error.js";
import {
  FileAccessKind,
  IsolationRootPurpose,
  RootAccessMode,
  type ActivePathGuard,
  type IsolationRoot,
  type PathGuardRefusal,
} from "../../service-isolation/types.js";
import { makeTempDir } from "../watch/fixtures.js";

const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sandbox(): { root: string; allowedDir: string; outsideDir: string; packageDir: string; roots: IsolationRoot[] } {
  const root = makeTempDir("path-guard");
  createdDirs.push(root);
  const allowedDir = join(root, "home", ".muggle-ai");
  const outsideDir = join(root, "home", "Documents");
  const packageDir = join(root, "package");
  for (const dir of [allowedDir, outsideDir, packageDir]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(outsideDir, "secret.txt"), "private");
  writeFileSync(join(packageDir, "page.html"), "<p>page</p>");
  const roots: IsolationRoot[] = [
    { purpose: IsolationRootPurpose.MuggleData, path: allowedDir, isFile: false, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.ClaudeGlobalConfig, path: join(root, "home", ".claude.json"), isFile: true, access: RootAccessMode.ReadWrite },
    { purpose: IsolationRootPurpose.MugglePackage, path: packageDir, isFile: false, access: RootAccessMode.ReadOnly },
  ];
  return { root: root, allowedDir: allowedDir, outsideDir: outsideDir, packageDir: packageDir, roots: roots };
}

function guardOver(roots: IsolationRoot[], refusals: PathGuardRefusal[]): ActivePathGuard {
  return { roots: roots, platform: process.platform, onRefusal: (refusal) => refusals.push(refusal) };
}

describe("path guard", () => {
  it("does nothing while no guard is active", () => {
    const { outsideDir } = sandbox();
    expect(isPathGuardActive()).toBe(false);
    expect(() => assertPathAllowed(join(outsideDir, "secret.txt"), FileAccessKind.Read)).not.toThrow();
  });

  it("admits reads and writes inside a read-write root", () => {
    const { allowedDir, roots } = sandbox();
    const refusals: PathGuardRefusal[] = [];
    withPathGuard(guardOver(roots, refusals), () => {
      guardedFs.mkdirSync(join(allowedDir, "watch"), { recursive: true });
      guardedFs.writeFileSync(join(allowedDir, "watch", "state.json"), "{}");
      expect(guardedFs.readFileSync(join(allowedDir, "watch", "state.json"), "utf-8")).toBe("{}");
    });
    expect(refusals).toEqual([]);
  });

  it("refuses a path outside every root with a typed error after telling the sink", () => {
    const { outsideDir, roots } = sandbox();
    const refusals: PathGuardRefusal[] = [];
    withPathGuard(guardOver(roots, refusals), () => {
      expect(() => guardedFs.readFileSync(join(outsideDir, "secret.txt"), "utf-8")).toThrow(PathOutsideRootsError);
    });
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatchObject({ access: FileAccessKind.Read, reason: "outside the service's allowed roots" });
  });

  it("refuses a .. escape out of an allowed root", () => {
    const { allowedDir, roots } = sandbox();
    const refusals: PathGuardRefusal[] = [];
    const escaping = join(allowedDir, "..", "Documents", "secret.txt");
    withPathGuard(guardOver(roots, refusals), () => {
      expect(() => guardedFs.existsSync(escaping)).toThrow(PathOutsideRootsError);
    });
    expect(refusals[0].resolvedPath.toLowerCase()).not.toContain(".muggle-ai");
  });

  it("refuses a link or junction inside a root that points outside it", () => {
    const { allowedDir, outsideDir, roots } = sandbox();
    const linkPath = join(allowedDir, "linked-documents");
    // A junction needs no privilege on Windows; elsewhere a directory symlink does the same.
    symlinkSync(outsideDir, linkPath, process.platform === "win32" ? "junction" : "dir");
    const refusals: PathGuardRefusal[] = [];
    withPathGuard(guardOver(roots, refusals), () => {
      expect(() => guardedFs.readFileSync(join(linkPath, "secret.txt"), "utf-8")).toThrow(PathOutsideRootsError);
      expect(() => guardedFs.writeFileSync(join(linkPath, "planted.txt"), "x")).toThrow(PathOutsideRootsError);
    });
    expect(refusals).toHaveLength(2);
    expect(resolveRealPath(join(linkPath, "secret.txt")).toLowerCase()).toContain("documents");
  });

  it("lets the package root be read but never written or deleted", () => {
    const { packageDir, roots } = sandbox();
    const refusals: PathGuardRefusal[] = [];
    withPathGuard(guardOver(roots, refusals), () => {
      expect(guardedFs.readFileSync(join(packageDir, "page.html"), "utf-8")).toBe("<p>page</p>");
      expect(() => guardedFs.writeFileSync(join(packageDir, "page.html"), "changed")).toThrow(PathOutsideRootsError);
      expect(() => guardedFs.rmSync(join(packageDir, "page.html"))).toThrow(PathOutsideRootsError);
    });
    expect(refusals.map((refusal) => refusal.reason)).toEqual(["muggle-package is read-only", "muggle-package is read-only"]);
  });

  it("admits a file root itself and nothing beside it", () => {
    const { root, roots } = sandbox();
    const refusals: PathGuardRefusal[] = [];
    withPathGuard(guardOver(roots, refusals), () => {
      guardedFs.writeFileSync(join(root, "home", ".claude.json"), "{}");
      expect(() => guardedFs.writeFileSync(join(root, "home", ".claude.json.bak"), "{}")).toThrow(PathOutsideRootsError);
    });
    expect(refusals).toHaveLength(1);
  });

  it("checks both ends of a rename", () => {
    const { allowedDir, outsideDir, roots } = sandbox();
    writeFileSync(join(allowedDir, "staged.json"), "{}");
    const refusals: PathGuardRefusal[] = [];
    withPathGuard(guardOver(roots, refusals), () => {
      expect(() => guardedFs.renameSync(join(allowedDir, "staged.json"), join(outsideDir, "moved.json"))).toThrow(PathOutsideRootsError);
    });
    expect(refusals[0].access).toBe(FileAccessKind.Write);
  });

  it("still refuses when the sink itself fails, and restores the earlier guard afterwards", () => {
    const { outsideDir, roots } = sandbox();
    const failingGuard: ActivePathGuard = {
      roots: roots,
      platform: process.platform,
      onRefusal: () => {
        throw new Error("ledger unwritable");
      },
    };
    withPathGuard(failingGuard, () => {
      expect(() => assertPathAllowed(join(outsideDir, "secret.txt"), FileAccessKind.Read)).toThrow(PathOutsideRootsError);
      expect(isPathGuardActive()).toBe(true);
    });
    expect(isPathGuardActive()).toBe(false);
  });
});

describe("resolveIsolationRoots", () => {
  it("allows the Claude, Codex and Muggle folders read-write and the package read-only", () => {
    const roots = resolveIsolationRoots({ env: {}, homeDir: join("/", "home", "me"), muggleDataDir: join("/", "home", "me", ".muggle-ai"), packageRootDir: join("/", "pkg") });
    expect(roots.map((root) => [root.purpose, root.access])).toEqual([
      [IsolationRootPurpose.ClaudeConfig, RootAccessMode.ReadWrite],
      [IsolationRootPurpose.ClaudeGlobalConfig, RootAccessMode.ReadWrite],
      [IsolationRootPurpose.CodexHome, RootAccessMode.ReadWrite],
      [IsolationRootPurpose.MuggleData, RootAccessMode.ReadWrite],
      [IsolationRootPurpose.MugglePackage, RootAccessMode.ReadOnly],
    ]);
    expect(roots[0].path).toMatch(/\.claude$/);
    expect(roots[2].path).toMatch(/\.codex$/);
  });

  it("follows CLAUDE_CONFIG_DIR and CODEX_HOME as the agents do", () => {
    const roots = resolveIsolationRoots({
      env: { CLAUDE_CONFIG_DIR: join("/", "alt", "claude"), CODEX_HOME: join("/", "alt", "codex") },
      homeDir: join("/", "home", "me"),
      muggleDataDir: join("/", "home", "me", ".muggle-ai"),
      packageRootDir: join("/", "pkg"),
    });
    expect(roots[0].path).toMatch(/alt[\\/]claude$/);
    expect(roots[1].path).toMatch(/alt[\\/]claude[\\/]\.claude\.json$/);
    expect(roots[2].path).toMatch(/alt[\\/]codex$/);
  });
});
