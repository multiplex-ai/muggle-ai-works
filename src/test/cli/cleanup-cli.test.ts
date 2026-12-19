import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import { getActiveElectronAppReleaseStream } from "../../../packages/mcps/src/shared/config.js";
import { buildElectronAppDirName } from "../../../packages/mcps/src/shared/electron-app-install-dir.js";
import { ElectronAppReleaseStream } from "../../../packages/mcps/src/shared/runtime-target-types.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const CLI_SOURCE_ENTRY = join(REPO_ROOT, "src", "cli", "main.ts");
const ACTIVE_VERSION = "1.38.3";
const CLI_RUN_TIMEOUT_MS = 90_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const activeLane = getActiveElectronAppReleaseStream();
const otherLane = Object.values(ElectronAppReleaseStream).find((releaseStream) => releaseStream !== activeLane)!;

function laneDirectoryName(version: string, releaseStream: ElectronAppReleaseStream): string {
  return buildElectronAppDirName({ version: version, releaseStream: releaseStream });
}

/**
 * Runs the real `muggle` CLI from source, the way a user's shell does, against an isolated home.
 * @returns Exit code, stdout, and stderr, where the logger writes its JSON lines.
 */
function runMuggleCli(
  homeDirectory: string,
  args: string[],
): { exitCode: number | null; stdout: string; stderr: string } {
  const cliRun = spawnSync(process.execPath, ["--import", "tsx", CLI_SOURCE_ENTRY, ...args], {
    cwd: REPO_ROOT,
    env: { ...process.env, HOME: homeDirectory, USERPROFILE: homeDirectory, ELECTRON_APP_VERSION: ACTIVE_VERSION },
    encoding: "utf-8",
    timeout: CLI_RUN_TIMEOUT_MS,
    windowsHide: true,
  });
  return { exitCode: cliRun.status, stdout: cliRun.stdout, stderr: cliRun.stderr };
}

function readCleanupLogLine(stderr: string): Record<string, unknown> {
  const logLine = stderr.split(/\r?\n/).find((line) => line.includes("\"Cleanup completed\""));
  if (!logLine) throw new Error(`No "Cleanup completed" log line in:\n${stderr}`);
  return JSON.parse(logLine) as Record<string, unknown>;
}

describe("muggle cleanup, run as a subprocess", () => {
  let homeDirectory: string;
  let electronAppDirectory: string;
  let oldRunFolderPath: string;
  let newRunFolderPath: string;

  function makeInstall(directoryName: string, fileBytes: number): string {
    const installPath = join(electronAppDirectory, directoryName);
    mkdirSync(installPath, { recursive: true });
    writeFileSync(join(installPath, "app.bin"), Buffer.alloc(fileBytes));
    return installPath;
  }

  function makeRunFolder(installPath: string, ageDays: number): string {
    const startedAt = new Date(Date.now() - ageDays * DAY_MS);
    const runFolderPath = join(installPath, "user_data", "runtime", startedAt.toISOString().replace(/:/g, "-"));
    mkdirSync(join(runFolderPath, "screenshot"), { recursive: true });
    writeFileSync(join(runFolderPath, "screenshot", "step.jpg"), Buffer.alloc(4096));
    for (const entryPath of [join(runFolderPath, "screenshot", "step.jpg"), join(runFolderPath, "screenshot"), runFolderPath]) {
      utimesSync(entryPath, startedAt, startedAt);
    }
    return runFolderPath;
  }

  beforeEach(() => {
    homeDirectory = mkdtempSync(join(tmpdir(), "mgl-cleanup-cli-"));
    electronAppDirectory = join(homeDirectory, ".muggle-ai", "electron-app");
    const activeInstallPath = makeInstall(laneDirectoryName(ACTIVE_VERSION, activeLane), 1024);
    oldRunFolderPath = makeRunFolder(activeInstallPath, 10);
    newRunFolderPath = makeRunFolder(activeInstallPath, 1);
    mkdirSync(join(activeInstallPath, "user_data", "runtime", "remote_artifacts"), { recursive: true });
    makeInstall(laneDirectoryName("1.38.1", activeLane), 1024);
    makeInstall(laneDirectoryName("1.30.0", activeLane), 2048);
    makeInstall(laneDirectoryName("1.38.3", otherLane), 1024);
    makeInstall(laneDirectoryName("1.29.8", otherLane), 2048);
  });

  afterEach(() => {
    rmSync(homeDirectory, { recursive: true, force: true });
  });

  it("dry-runs, then frees the old installs of both lanes and the expired run folder", () => {
    const entriesBefore = readdirSync(electronAppDirectory).sort();

    const dryRun = runMuggleCli(homeDirectory, ["cleanup", "--dry-run"]);

    expect(dryRun.exitCode).toBe(0);
    expect(readdirSync(electronAppDirectory).sort()).toEqual(entriesBefore);
    expect(existsSync(oldRunFolderPath)).toBe(true);
    expect(dryRun.stdout).toContain(`  v1.30.0 [${activeLane}] (2.0 KB)`);
    expect(dryRun.stdout).toContain(`  v1.29.8 [${otherLane}] (2.0 KB)`);
    expect(dryRun.stdout).toContain(`  v${ACTIVE_VERSION} [${activeLane}]: 1 run folder(s) (4.0 KB)`);
    expect(dryRun.stdout).toContain("Would free: 8.0 KB total (installs 4.0 KB, run data 4.0 KB)");
    expect(readCleanupLogLine(dryRun.stderr)).toMatchObject({
      dryRun: true,
      removedInstalls: 2,
      removedRunFolders: 1,
      freedBytes: 8192,
    });

    const cleanupRun = runMuggleCli(homeDirectory, ["cleanup"]);

    expect(cleanupRun.exitCode).toBe(0);
    expect(readdirSync(electronAppDirectory).sort()).toEqual(
      [
        laneDirectoryName(ACTIVE_VERSION, activeLane),
        laneDirectoryName("1.38.1", activeLane),
        laneDirectoryName("1.38.3", otherLane),
      ].sort(),
    );
    expect(existsSync(oldRunFolderPath)).toBe(false);
    expect(existsSync(newRunFolderPath)).toBe(true);
    expect(cleanupRun.stdout).toContain("Freed: 8.0 KB total (installs 4.0 KB, run data 4.0 KB)");
    expect(readCleanupLogLine(cleanupRun.stderr)).toMatchObject({ dryRun: false, freedBytes: 8192 });
  }, CLI_RUN_TIMEOUT_MS * 2);
});
