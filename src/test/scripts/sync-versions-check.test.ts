import { spawnSync } from "child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { afterEach, describe, expect, it } from "vitest";

const repositoryRootPath = join(__dirname, "..", "..", "..");
const syncVersionsScriptPath = join(repositoryRootPath, "scripts", "sync-versions.mjs");
const codexMarketplaceRelativePath = join(".agents", "plugins", "marketplace.json");
const claudeMarketplaceRelativePath = join(".claude-plugin", "marketplace.json");

const temporaryRepositoryPaths: string[] = [];

afterEach(() => {
  for (const temporaryRepositoryPath of temporaryRepositoryPaths.splice(0)) {
    rmSync(temporaryRepositoryPath, { recursive: true, force: true });
  }
});

/**
 * Build a throwaway repository holding the sync script, a package.json, and two marketplace manifests.
 * @param params - The package version and the version the Codex marketplace manifest carries.
 * @returns The temporary repository's root path.
 */
function createRepositoryWithManifests(params: { packageVersion: string; codexMarketplaceVersion: string }): string {
  const temporaryRepositoryPath = mkdtempSync(join(tmpdir(), "muggle-sync-versions-"));
  temporaryRepositoryPaths.push(temporaryRepositoryPath);

  mkdirSync(join(temporaryRepositoryPath, "scripts"));
  copyFileSync(syncVersionsScriptPath, join(temporaryRepositoryPath, "scripts", "sync-versions.mjs"));
  writeFileSync(join(temporaryRepositoryPath, "package.json"), JSON.stringify({ version: params.packageVersion }));

  const manifestVersionsByPath = [
    { relativePath: codexMarketplaceRelativePath, version: params.codexMarketplaceVersion },
    { relativePath: claudeMarketplaceRelativePath, version: params.packageVersion },
  ];
  for (const { relativePath, version } of manifestVersionsByPath) {
    const manifestPath = join(temporaryRepositoryPath, relativePath);
    mkdirSync(dirname(manifestPath), { recursive: true });
    writeFileSync(manifestPath, JSON.stringify({ plugins: [{ name: "muggle", version: version }] }));
  }

  return temporaryRepositoryPath;
}

/**
 * Run the sync script's check mode inside a repository.
 * @param repositoryPath - Root of the repository to check.
 * @returns The exit status and combined output.
 */
function runVersionCheck(repositoryPath: string): { exitStatus: number | null; output: string } {
  const checkRun = spawnSync(process.execPath, [join(repositoryPath, "scripts", "sync-versions.mjs"), "--check"], {
    encoding: "utf-8",
  });
  return { exitStatus: checkRun.status, output: `${checkRun.stdout}${checkRun.stderr}` };
}

// The 5.38.0 release commit bumped six manifests and left the Codex marketplace at
// 5.36.0. CI never noticed: `build` runs sync-versions first, so the plugin-manifest
// verifier only ever saw the synced copy in CI's own checkout.
describe("sync-versions --check", () => {
  it("fails and names a committed manifest whose version drifted, without rewriting it", () => {
    const repositoryPath = createRepositoryWithManifests({ packageVersion: "5.38.0", codexMarketplaceVersion: "5.36.0" });
    const codexMarketplacePath = join(repositoryPath, codexMarketplaceRelativePath);
    const committedCodexMarketplace = readFileSync(codexMarketplacePath, "utf-8");

    const { exitStatus, output } = runVersionCheck(repositoryPath);

    expect(exitStatus).toBe(1);
    expect(output).toContain("marketplace.json");
    expect(output).toContain("plugins");
    expect(output).not.toContain(".claude-plugin");
    expect(readFileSync(codexMarketplacePath, "utf-8")).toBe(committedCodexMarketplace);
  });

  it("passes when every manifest carries the package version", () => {
    const repositoryPath = createRepositoryWithManifests({ packageVersion: "5.38.0", codexMarketplaceVersion: "5.38.0" });

    expect(runVersionCheck(repositoryPath).exitStatus).toBe(0);
  });
});

describe("CI checks committed manifest versions", () => {
  const workflow = readFileSync(join(repositoryRootPath, ".github", "workflows", "ci.yml"), "utf-8").replace(/\r\n/g, "\n");

  it("runs the version check before the build that would sync the drift away", () => {
    const jobStartAt = workflow.indexOf("\n  verify-compatibility:\n");
    const nextJobAt = workflow.slice(jobStartAt + 1).search(/\n {2}[a-z][\w-]*:\n/);
    const verifyCompatibilityJob = nextJobAt === -1 ? workflow.slice(jobStartAt) : workflow.slice(jobStartAt, jobStartAt + 1 + nextJobAt);
    const versionCheckAt = verifyCompatibilityJob.indexOf("pnpm run verify:versions");
    const buildAt = verifyCompatibilityJob.indexOf("pnpm run build");

    expect(jobStartAt, "ci.yml no longer has a verify-compatibility job").toBeGreaterThan(-1);
    expect(versionCheckAt, "verify-compatibility no longer runs `pnpm run verify:versions`").toBeGreaterThan(-1);
    expect(versionCheckAt, "the version check runs after the build has already synced the manifests").toBeLessThan(buildAt);
  });
});
