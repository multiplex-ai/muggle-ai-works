/**
 * Cleanup command - removes old electron-app versions on every release lane, expired Studio run data
 * and obsolete skills to free disk space.
 */

import {
  type Dirent,
  existsSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
} from "fs";
import { homedir } from "os";
import * as path from "path";
import { fileURLToPath } from "url";

import {
  ElectronAppReleaseStream,
  getDataDir,
  getElectronAppDir,
  getLogger,
  parseElectronAppDirName,
} from "../../packages/mcps/src/index.js";
import {
  listRunningInstallDirectoryNames,
  normalizeInstallDirectoryName,
} from "../../scripts/running-studio-installs.mjs";
import {
  DEFAULT_RUN_DATA_RETENTION_DAYS,
  KEEP_RUN_DAYS_FLAG,
  MINIMUM_RUN_DATA_RETENTION_DAYS,
  PREVIOUS_INSTALLS_KEPT_PER_LANE,
} from "./cleanup-constants.js";
import { getDirectorySize, measureDirectory } from "./cleanup-disk-usage.js";
import { cleanupExpiredRunData, getRunDataDirectory, parseRunDataRetentionDays } from "./cleanup-run-data.js";
import {
  ElectronAppInstallKind,
  type ICleanupOptions,
  type IInstallCleanupOutcome,
  type IInstalledVersion,
  type IObsoleteSkill,
  type IRunDataCleanupOutcome,
} from "./cleanup-types.js";

const logger = getLogger();

/** Cursor skills directory path components. */
const CURSOR_SKILLS_DIR = ".cursor";
const CURSOR_SKILLS_SUBDIR = "skills";

/** Prefix for muggle skills. */
const MUGGLE_SKILL_PREFIX = "muggle";

/**
 * Resolve the muggle alias-skill manifest. The file ships under `plugin/skills/` so it
 * is reachable from both this source location (`src/cli/`) and the bundled output (`dist/`)
 * by walking up to the package root. Single source of truth shared with
 * scripts/postinstall.mjs.
 */
function loadMuggleAliasSkills (): Set<string> {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  while (dir !== path.dirname(dir)) {
    const manifestPath = path.join(dir, "plugin", "skills", "_aliases.json");
    if (existsSync(manifestPath)) {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf-8")) as { aliases: string[] };
      return new Set<string>(parsed.aliases);
    }
    dir = path.dirname(dir);
  }
  throw new Error("Could not locate plugin/skills/_aliases.json relative to cleanup module");
}

const MUGGLE_ALIAS_SKILLS = loadMuggleAliasSkills();

/** Install manifest filename. */
const INSTALL_MANIFEST_FILE = "install-manifest.json";

/**
 * Install manifest structure.
 */
interface IInstallManifest {
  /** Package version that was installed. */
  packageVersion?: string;
  /** List of skill directory names that were installed. */
  skills?: string[];
  /** ISO timestamp of installation. */
  installedAt?: string;
}

/**
 * Get the electron-app base directory: the parent of the install the runtime launches.
 * @returns Path to ~/.muggle-ai/electron-app
 */
function getElectronAppBaseDir (): string {
  return path.dirname(getElectronAppDir());
}

/**
 * Get the Cursor skills directory.
 * @returns Path to ~/.cursor/skills
 */
function getCursorSkillsDir (): string {
  return path.join(homedir(), CURSOR_SKILLS_DIR, CURSOR_SKILLS_SUBDIR);
}

/**
 * Get the install manifest path.
 * @returns Path to ~/.muggle-ai/install-manifest.json
 */
function getInstallManifestPath (): string {
  return path.join(getDataDir(), INSTALL_MANIFEST_FILE);
}

/**
 * Read the install manifest from disk.
 * @returns Parsed manifest or null if not found/invalid.
 */
function readInstallManifest (): IInstallManifest | null {
  const manifestPath = getInstallManifestPath();

  if (!existsSync(manifestPath)) {
    return null;
  }

  try {
    const content = readFileSync(manifestPath, "utf-8");
    const manifest = JSON.parse(content) as unknown;

    if (typeof manifest !== "object" || manifest === null || Array.isArray(manifest)) {
      return null;
    }

    return manifest as IInstallManifest;
  } catch {
    return null;
  }
}

/**
 * List obsolete muggle skills that are installed but not in the current manifest.
 * @returns Array of obsolete skill info.
 */
export function listObsoleteSkills (): IObsoleteSkill[] {
  const skillsDir = getCursorSkillsDir();
  const manifest = readInstallManifest();
  const obsoleteSkills: IObsoleteSkill[] = [];

  if (!existsSync(skillsDir)) {
    return obsoleteSkills;
  }

  const manifestSkills = new Set(manifest?.skills ?? []);

  try {
    const entries = readdirSync(skillsDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      if (!entry.name.startsWith(MUGGLE_SKILL_PREFIX) && !MUGGLE_ALIAS_SKILLS.has(entry.name)) {
        continue;
      }

      if (manifestSkills.has(entry.name)) {
        continue;
      }

      const skillPath = path.join(skillsDir, entry.name);
      const sizeBytes = getDirectorySize(skillPath);

      obsoleteSkills.push({
        name: entry.name,
        path: skillPath,
        sizeBytes: sizeBytes,
      });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.warn("Failed to list obsolete skills", { error: errorMessage });
  }

  return obsoleteSkills;
}

/**
 * Remove obsolete skills.
 * @param options - Cleanup options.
 * @returns Object with removed skills and freed bytes.
 */
export function cleanupObsoleteSkills (options: { dryRun?: boolean } = {}): {
  removed: IObsoleteSkill[];
  freedBytes: number;
} {
  const { dryRun = false } = options;
  const obsoleteSkills = listObsoleteSkills();
  const removed: IObsoleteSkill[] = [];
  let freedBytes = 0;

  for (const skill of obsoleteSkills) {
    if (!dryRun) {
      try {
        rmSync(skill.path, { recursive: true, force: true });
        logger.info("Removed obsolete skill", {
          skill: skill.name,
          freedBytes: skill.sizeBytes,
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logger.error("Failed to remove skill", {
          skill: skill.name,
          error: errorMessage,
        });
        continue;
      }
    }

    removed.push(skill);
    freedBytes += skill.sizeBytes;
  }

  return { removed: removed, freedBytes: freedBytes };
}

/**
 * Format bytes as human-readable string.
 * @param bytes - Size in bytes.
 * @returns Formatted string (e.g., "150 MB").
 */
export function formatBytes (bytes: number): string {
  if (bytes === 0) {
    return "0 B";
  }

  const units = ["B", "KB", "MB", "GB"];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const size = bytes / Math.pow(k, i);

  return `${size.toFixed(1)} ${units[i]}`;
}

/**
 * Compare semver versions.
 * @param a - First version.
 * @param b - Second version.
 * @returns Negative if a < b, positive if a > b, 0 if equal.
 */
function compareVersions (a: string, b: string): number {
  const partsA = a.split(".").map(Number);
  const partsB = b.split(".").map(Number);

  for (let i = 0; i < 3; i++) {
    const partA = partsA[i] || 0;
    const partB = partsB[i] || 0;

    if (partA !== partB) {
      return partA - partB;
    }
  }

  return 0;
}

/**
 * Order installs by release stream, then newest version first within a stream.
 * @param first - First install.
 * @param second - Second install.
 * @returns Negative when `first` lists before `second`.
 */
function compareInstallsByStreamThenVersion (first: IInstalledVersion, second: IInstalledVersion): number {
  const releaseStreams = Object.values(ElectronAppReleaseStream);
  const streamOrder =
    releaseStreams.indexOf(first.releaseStream) - releaseStreams.indexOf(second.releaseStream);
  if (streamOrder !== 0) {
    return streamOrder;
  }
  return compareVersions(second.version, first.version);
}

/**
 * Classify an electron-app entry as a directory, a live link, or a broken link.
 * @param entry - Directory entry, typed without following links.
 * @param entryPath - Full path to the entry.
 * @returns The entry's kind, or null when it is neither a directory nor a link.
 */
function resolveInstallKind (entry: Dirent, entryPath: string): ElectronAppInstallKind | null {
  if (entry.isDirectory()) {
    return ElectronAppInstallKind.Directory;
  }
  if (!entry.isSymbolicLink()) {
    return null;
  }
  try {
    return statSync(entryPath).isDirectory() ? ElectronAppInstallKind.Link : ElectronAppInstallKind.BrokenLink;
  } catch {
    return ElectronAppInstallKind.BrokenLink;
  }
}

/**
 * Read where a link points, as stored in the link.
 * @param linkPath - Path to the link.
 * @returns The stored target, or undefined when it cannot be read.
 */
function readLinkTarget (linkPath: string): string | undefined {
  try {
    return readlinkSync(linkPath);
  } catch {
    return undefined;
  }
}

/**
 * Resolve a path through every link to the directory it lands on.
 * @param entryPath - Path to resolve.
 * @returns The canonical path, or the input when it cannot be resolved.
 */
function resolveCanonicalPath (entryPath: string): string {
  try {
    return realpathSync.native(entryPath);
  } catch {
    return entryPath;
  }
}

/**
 * List every studio install under `~/.muggle-ai/electron-app`, across release streams.
 *
 * Entry names are classified by {@link parseElectronAppDirName}, the inverse of
 * the rule the runtime uses to pick its install directory, so a staging install
 * (`1.13.13-staging`) lists alongside production ones (`1.13.9`). Links are
 * listed too, since the runtime launches through a live one.
 * @returns Installs grouped by release stream, newest version first within each.
 *
 * Output shape: `[{ directoryName: "1.13.13-staging", version: "1.13.13", releaseStream: "staging",
 * kind: "directory", sizeBytes: 502792192, runDataBytes: 31457280, isActive: true, path: "..." }]`
 */
export function listInstalledVersions (): IInstalledVersion[] {
  const baseDir = getElectronAppBaseDir();
  const activeDirectoryName = path.basename(getElectronAppDir());
  const versions: IInstalledVersion[] = [];

  if (!existsSync(baseDir)) {
    return versions;
  }

  try {
    const entries = readdirSync(baseDir, { withFileTypes: true });

    for (const entry of entries) {
      const installDirName = parseElectronAppDirName(entry.name);
      if (!installDirName) {
        continue;
      }

      const versionPath = path.join(baseDir, entry.name);
      const installKind = resolveInstallKind(entry, versionPath);
      if (!installKind) {
        continue;
      }

      const isDirectory = installKind === ElectronAppInstallKind.Directory;
      const runDataDirectory = getRunDataDirectory(versionPath);
      const runDataBytes = isDirectory ? getDirectorySize(runDataDirectory) : 0;
      const appBytes = isDirectory ? measureDirectory(versionPath, runDataDirectory).sizeBytes : 0;

      versions.push({
        directoryName: entry.name,
        version: installDirName.version,
        releaseStream: installDirName.releaseStream,
        path: versionPath,
        kind: installKind,
        linkTarget: isDirectory ? undefined : readLinkTarget(versionPath),
        sizeBytes: appBytes + runDataBytes,
        runDataBytes: runDataBytes,
        isActive: entry.name === activeDirectoryName,
      });
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.warn("Failed to list installed versions", { error: errorMessage });
  }

  versions.sort(compareInstallsByStreamThenVersion);

  return versions;
}

/**
 * Select the real install directories of one release stream, which are all cleanup may delete.
 * @param installs - Installs from {@link listInstalledVersions}.
 * @param releaseStream - Stream to select.
 * @returns That stream's directories, in listing order.
 */
function selectStreamDirectories (
  installs: IInstalledVersion[],
  releaseStream: ElectronAppReleaseStream,
): IInstalledVersion[] {
  return installs.filter(
    (install) => install.releaseStream === releaseStream && install.kind === ElectronAppInstallKind.Directory,
  );
}

/**
 * Resolve the directories that live links land on, in any stream.
 * @param installs - Installs from {@link listInstalledVersions}.
 * @returns Canonical paths of every live link's target.
 */
function resolveLinkedDirectoryPaths (installs: IInstalledVersion[]): Set<string> {
  return new Set(
    installs
      .filter((install) => install.kind === ElectronAppInstallKind.Link)
      .map((install) => resolveCanonicalPath(install.path)),
  );
}

/**
 * Select the install directories cleanup should remove, across every release lane.
 *
 * Each lane keeps its newest directories besides the active install: on the active
 * lane that is the rollback install, on another lane the install that lane's CLI
 * launches. Links, and any directory a live link lands on, are never selected:
 * deleting a link's target breaks whatever launches through it.
 * @param installs - Installs from {@link listInstalledVersions}.
 * @param isKeepingOnlyActive - Whether `--all` was passed, so no previous install is kept.
 * @returns The directories to remove, in listing order.
 */
function selectInstallsToRemove (installs: IInstalledVersion[], isKeepingOnlyActive: boolean): IInstalledVersion[] {
  const linkedDirectoryPaths = resolveLinkedDirectoryPaths(installs);
  const previousInstallsKept = isKeepingOnlyActive
    ? PREVIOUS_INSTALLS_KEPT_PER_LANE.withAll
    : PREVIOUS_INSTALLS_KEPT_PER_LANE.byDefault;
  const installsToRemove: IInstalledVersion[] = [];

  for (const releaseStream of Object.values(ElectronAppReleaseStream)) {
    let keptCount = 0;
    for (const install of selectStreamDirectories(installs, releaseStream)) {
      if (install.isActive || linkedDirectoryPaths.has(resolveCanonicalPath(install.path))) {
        continue;
      }
      if (keptCount < previousInstallsKept) {
        keptCount++;
        continue;
      }
      installsToRemove.push(install);
    }
  }

  return installsToRemove;
}

/**
 * Remove old electron-app installs on every release lane.
 *
 * The active install always stays, and by default the newest other install of each
 * lane stays too (see {@link selectInstallsToRemove}). An install a running Studio
 * executes from is kept, and when running processes cannot be listed no install is
 * removed, so a run is never pulled out from under itself.
 * @param options - Cleanup options.
 * @param installs - Installs to choose from; listed from disk when omitted.
 * @returns Removed installs, freed bytes, and the installs a running Studio kept.
 */
export function cleanupOldVersions (
  options: ICleanupOptions = {},
  installs: IInstalledVersion[] = listInstalledVersions(),
): IInstallCleanupOutcome {
  const { all = false, dryRun = false } = options;
  const cleanupOutcome: IInstallCleanupOutcome = {
    removed: [],
    freedBytes: 0,
    keptForRunningStudio: [],
    isProcessListUnavailable: false,
  };

  const installsToRemove = selectInstallsToRemove(installs, all);
  if (installsToRemove.length === 0) {
    return cleanupOutcome;
  }

  const runningDirectoryNames = listRunningInstallDirectoryNames({ appDir: getElectronAppBaseDir() });
  if (runningDirectoryNames === null) {
    logger.warn("Could not list running processes; keeping every install");
    cleanupOutcome.isProcessListUnavailable = true;
    return cleanupOutcome;
  }

  for (const install of installsToRemove) {
    if (runningDirectoryNames.has(normalizeInstallDirectoryName(install.directoryName))) {
      cleanupOutcome.keptForRunningStudio.push(install);
      continue;
    }

    if (!dryRun) {
      try {
        rmSync(install.path, { recursive: true, force: true });
        logger.info("Removed old version", {
          version: install.directoryName,
          freedBytes: install.sizeBytes,
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logger.error("Failed to remove version", {
          version: install.directoryName,
          error: errorMessage,
        });
        continue;
      }
    }

    cleanupOutcome.removed.push(install);
    cleanupOutcome.freedBytes += install.sizeBytes;
  }

  return cleanupOutcome;
}

/**
 * Format an install's version and release stream.
 * @param install - Install to label.
 * @returns Label such as "v1.13.13 [staging]".
 */
function formatInstallLabel (install: IInstalledVersion): string {
  return `v${install.version} [${install.releaseStream}]`;
}

/**
 * Format where a link points.
 * @param install - Link install.
 * @returns The stored target, or a placeholder when it could not be read.
 */
function formatLinkTarget (install: IInstalledVersion): string {
  return install.linkTarget ?? "(unreadable target)";
}

/**
 * Format one line of the versions listing.
 * @param install - Directory or live link.
 * @returns Line such as "v1.13.13 [staging] (active) - 12.5 GB (run data 12.0 GB)".
 */
function formatInstallListing (install: IInstalledVersion): string {
  const activeMarker = install.isActive ? " (active)" : "";
  const location =
    install.kind === ElectronAppInstallKind.Link
      ? `-> ${formatLinkTarget(install)}`
      : `- ${formatBytes(install.sizeBytes)}${formatRunDataShare(install.runDataBytes)}`;
  return `${formatInstallLabel(install)}${activeMarker} ${location}`;
}

/**
 * Format the run-data part of a size.
 * @param runDataBytes - Bytes under `user_data/runtime`.
 * @returns Suffix such as " (run data 12.0 GB)", or empty when there is none.
 */
function formatRunDataShare (runDataBytes: number): string {
  return runDataBytes > 0 ? ` (run data ${formatBytes(runDataBytes)})` : "";
}

/**
 * Execute the versions command - list installed versions.
 */
export async function versionsCommand (): Promise<void> {
  console.log("\nInstalled Electron App Versions");
  console.log("================================\n");

  const installs = listInstalledVersions();
  const launchableInstalls = installs.filter((install) => install.kind !== ElectronAppInstallKind.BrokenLink);
  const brokenLinks = installs.filter((install) => install.kind === ElectronAppInstallKind.BrokenLink);

  if (launchableInstalls.length === 0) {
    console.log("No versions installed.");
    console.log("Run 'muggle setup' to download the Electron app.\n");
  } else {
    for (const install of launchableInstalls) {
      console.log(`  ${formatInstallListing(install)}`);
    }

    const directories = launchableInstalls.filter(
      (install) => install.kind === ElectronAppInstallKind.Directory,
    );
    const totalSize = directories.reduce((sizeSoFar, install) => sizeSoFar + install.sizeBytes, 0);
    const totalRunDataBytes = directories.reduce((sizeSoFar, install) => sizeSoFar + install.runDataBytes, 0);

    console.log("");
    console.log(
      `Total: ${directories.length} version(s), ${formatBytes(totalSize)}${formatRunDataShare(totalRunDataBytes)}`,
    );
    if (totalRunDataBytes > 0) {
      console.log(`Run data is the per-run folders Studio keeps; 'muggle cleanup' removes those older than ${DEFAULT_RUN_DATA_RETENTION_DAYS} days.`);
    }
    console.log("");
  }

  if (brokenLinks.length > 0) {
    console.log("Broken links (target missing; nothing launches from them):");
    for (const brokenLink of brokenLinks) {
      const activeMarker = brokenLink.isActive ? " (active)" : "";
      console.log(`  ${brokenLink.directoryName}${activeMarker} -> ${formatLinkTarget(brokenLink)}`);
    }
    console.log("");
  }
}

/**
 * Resolve the run-data retention window from the typed flag value.
 * @param keepRunDaysText - The `--keep-run-days` value, or undefined when the flag was not passed.
 * @returns Whole days, or null when the value is invalid.
 */
function resolveRunDataRetentionDays (keepRunDaysText: string | undefined): number | null {
  return keepRunDaysText === undefined ? DEFAULT_RUN_DATA_RETENTION_DAYS : parseRunDataRetentionDays(keepRunDaysText);
}

/**
 * Remove old installs and print what was removed, or would be on a dry run.
 * @param installs - Installs from {@link listInstalledVersions}.
 * @param options - Cleanup options.
 * @returns The install cleanup outcome.
 */
function runInstallCleanup (installs: IInstalledVersion[], options: ICleanupOptions): IInstallCleanupOutcome {
  const directories = installs.filter((install) => install.kind === ElectronAppInstallKind.Directory);
  if (directories.length === 0) {
    console.log("No versions installed. Nothing to clean up.\n");
    return { removed: [], freedBytes: 0, keptForRunningStudio: [], isProcessListUnavailable: false };
  }

  const activeInstall = installs.find((install) => install.isActive);
  console.log(`Active version: ${activeInstall ? formatInstallLabel(activeInstall) : "unknown"}`);
  if (directories.length === 1) {
    console.log("Only one version is installed. Nothing to clean up.\n");
    return { removed: [], freedBytes: 0, keptForRunningStudio: [], isProcessListUnavailable: false };
  }
  console.log(
    options.all
      ? "Keeping only the active install and linked installs."
      : "Keeping the active install, the newest other install of each release lane, and linked installs.",
  );
  console.log("");

  const installCleanupOutcome = cleanupOldVersions(options, installs);

  if (installCleanupOutcome.isProcessListUnavailable) {
    console.log("Could not list running processes, so every install is kept.\n");
  }
  if (installCleanupOutcome.keptForRunningStudio.length > 0) {
    console.log("Kept, a running Studio uses it:");
    for (const install of installCleanupOutcome.keptForRunningStudio) {
      console.log(`  ${formatInstallLabel(install)}`);
    }
    console.log("");
  }

  if (installCleanupOutcome.removed.length === 0) {
    if (options.all || installCleanupOutcome.isProcessListUnavailable) {
      console.log("No old versions to remove.\n");
    } else {
      console.log("Keeping one previous version per release lane.");
      console.log("Use --all to remove all old versions.\n");
    }
    return installCleanupOutcome;
  }

  console.log(options.dryRun ? "Would remove:" : "Removed:");
  for (const install of installCleanupOutcome.removed) {
    console.log(`  ${formatInstallLabel(install)} (${formatBytes(install.sizeBytes)})`);
  }
  console.log("");
  return installCleanupOutcome;
}

/**
 * Remove expired run folders from the installs cleanup keeps and print them, or what would go on a dry run.
 * @param keptDirectories - Install directories that stay.
 * @param retentionDays - Days of run data to keep.
 * @param isDryRun - Report without deleting.
 * @returns The run-data cleanup outcome.
 */
function runRunDataCleanup (
  keptDirectories: IInstalledVersion[],
  retentionDays: number,
  isDryRun: boolean,
): IRunDataCleanupOutcome {
  const retentionLabel = retentionDays === 1 ? "1 day" : `${retentionDays} days`;
  console.log("Studio Run Data Cleanup");
  console.log("=======================\n");
  console.log(
    `Run folders older than ${retentionLabel} go from the installs kept (${KEEP_RUN_DAYS_FLAG} <days> to change).`,
  );
  console.log("");

  const runDataCleanupOutcome = cleanupExpiredRunData({
    installs: keptDirectories,
    retentionDays: retentionDays,
    isDryRun: isDryRun,
    nowMs: Date.now(),
  });

  if (runDataCleanupOutcome.removedRunFolderCount === 0) {
    console.log(`No run folders older than ${retentionLabel}. Nothing to clean up.\n`);
    return runDataCleanupOutcome;
  }

  console.log(isDryRun ? "Would remove:" : "Removed:");
  for (const installCleanup of runDataCleanupOutcome.installCleanups) {
    console.log(
      `  ${formatInstallLabel(installCleanup.install)}: ${installCleanup.removedRunFolders.length} run folder(s) (${formatBytes(installCleanup.freedBytes)})`,
    );
  }
  console.log("");
  return runDataCleanupOutcome;
}

/**
 * Remove obsolete skills and print them, or what would go on a dry run.
 * @param isDryRun - Report without deleting.
 * @returns Removed skills and freed bytes.
 */
function runSkillCleanup (isDryRun: boolean): { removed: IObsoleteSkill[]; freedBytes: number } {
  console.log("Skills Cleanup");
  console.log("==============\n");

  const obsoleteSkills = listObsoleteSkills();
  if (obsoleteSkills.length === 0) {
    console.log("No obsolete skills found. Nothing to clean up.\n");
    return { removed: [], freedBytes: 0 };
  }

  console.log(`Found ${obsoleteSkills.length} obsolete skill(s):\n`);
  const skillCleanupOutcome = cleanupObsoleteSkills({ dryRun: isDryRun });
  console.log(isDryRun ? "Would remove:" : "Removed:");
  for (const skill of skillCleanupOutcome.removed) {
    console.log(`  ${skill.name} (${formatBytes(skill.sizeBytes)})`);
  }
  console.log("");
  return skillCleanupOutcome;
}

/**
 * Execute the cleanup command: old installs on every release lane, expired run data in the
 * installs kept, and obsolete skills when asked.
 * @param options - Command options.
 */
export async function cleanupCommand (options: ICleanupOptions): Promise<void> {
  const retentionDays = resolveRunDataRetentionDays(options.keepRunDays);
  if (retentionDays === null) {
    console.error(
      `${KEEP_RUN_DAYS_FLAG} takes a whole number of days, ${MINIMUM_RUN_DATA_RETENTION_DAYS} or more; got "${options.keepRunDays}". Nothing was deleted.`,
    );
    process.exitCode = 1;
    return;
  }
  const isDryRun = options.dryRun === true;

  console.log("\nElectron App Cleanup");
  console.log("====================\n");
  if (isDryRun) {
    console.log("Dry run - showing what would be deleted:\n");
  }

  const installs = listInstalledVersions();
  const installCleanupOutcome = runInstallCleanup(installs, options);

  const removedInstallPaths = new Set(installCleanupOutcome.removed.map((install) => install.path));
  const keptDirectories = installs.filter(
    (install) => install.kind === ElectronAppInstallKind.Directory && !removedInstallPaths.has(install.path),
  );
  const runDataCleanupOutcome = runRunDataCleanup(keptDirectories, retentionDays, isDryRun);

  const skillCleanupOutcome = options.skills ? runSkillCleanup(isDryRun) : { removed: [], freedBytes: 0 };

  const totalRemovedCount =
    installCleanupOutcome.removed.length + runDataCleanupOutcome.removedRunFolderCount + skillCleanupOutcome.removed.length;
  const totalFreedBytes =
    installCleanupOutcome.freedBytes + runDataCleanupOutcome.freedBytes + skillCleanupOutcome.freedBytes;

  if (totalRemovedCount > 0) {
    const freedBreakdown = [
      `installs ${formatBytes(installCleanupOutcome.freedBytes)}`,
      `run data ${formatBytes(runDataCleanupOutcome.freedBytes)}`,
      ...(options.skills ? [`skills ${formatBytes(skillCleanupOutcome.freedBytes)}`] : []),
    ].join(", ");
    console.log(`${isDryRun ? "Would free" : "Freed"}: ${formatBytes(totalFreedBytes)} total (${freedBreakdown})`);
    console.log("");

    if (isDryRun) {
      console.log("Run without --dry-run to actually delete.\n");
    }
  }

  logger.info("Cleanup completed", {
    removed: totalRemovedCount,
    removedInstalls: installCleanupOutcome.removed.length,
    removedRunFolders: runDataCleanupOutcome.removedRunFolderCount,
    removedSkills: skillCleanupOutcome.removed.length,
    freedBytes: totalFreedBytes,
    installFreedBytes: installCleanupOutcome.freedBytes,
    runDataFreedBytes: runDataCleanupOutcome.freedBytes,
    skillFreedBytes: skillCleanupOutcome.freedBytes,
    keptForRunningStudio: installCleanupOutcome.keptForRunningStudio.map((install) => install.directoryName),
    runDataRetentionDays: retentionDays,
    dryRun: isDryRun,
    includeSkills: options.skills,
  });
}
