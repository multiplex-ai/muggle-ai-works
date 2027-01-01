/** Finds the apps a change belongs to, and the apps in a whole repository. */

import {
  BUNDLED_PAGE_FOLDER_PATTERN,
  CROSS_PLATFORM_KINDS,
  CROSS_PLATFORM_PART_TARGETS,
  MAX_SCAN_DEPTH,
  MAX_SCANNED_FOLDERS,
  SCAN_CONCURRENCY,
  SCAN_ONLY_IGNORED_FOLDER_NAMES,
  WEAK_EVIDENCE_KINDS,
} from "./app-target-constants.js";
import {
  AppTargetEnum,
  AppTargetEvidenceKindEnum,
  type IAppTargetEvidence,
  type IRepositoryScan,
} from "./app-target-types.js";
import { readAppleApps } from "./apple-app-reader.js";
import { readCrossPlatformAndWebApps } from "./cross-platform-and-web-reader.js";
import { isScannableFolderName, joinPath, parentFolder, type RepositoryFolders } from "./repository-folders.js";

function isStrong(evidence: IAppTargetEvidence): boolean {
  return !WEAK_EVIDENCE_KINDS.has(evidence.kind);
}

function isCrossPlatform(evidence: IAppTargetEvidence): boolean {
  return CROSS_PLATFORM_KINDS.has(evidence.kind);
}

/** Drops the targets a platform-specific file of a cross-platform project cannot affect. */
function narrowToTouchedPart(evidence: IAppTargetEvidence[], pathInApp: string): IAppTargetEvidence[] {
  if (!evidence.some(isCrossPlatform)) {
    return evidence;
  }
  const folder = pathInApp.includes("/") ? pathInApp.slice(0, pathInApp.indexOf("/")) : "";
  const suffix = /\.(\w+)\.[jt]sx?$/.exec(pathInApp)?.[1] ?? "";
  const touched = CROSS_PLATFORM_PART_TARGETS.get(folder) ?? CROSS_PLATFORM_PART_TARGETS.get(suffix);
  return touched === undefined
    ? evidence
    : evidence.map((entry) => ({ ...entry, targets: entry.targets.filter((target) => touched.includes(target)) }));
}

export class AppFinder {
  private readonly apps = new Map<string, Promise<IAppTargetEvidence[]>>();

  constructor(private readonly folders: RepositoryFolders) {}

  /** The nearest app around a changed file; empty when no folder above it holds one. */
  async findNearestApp(file: string): Promise<IAppTargetEvidence[]> {
    let fallback: IAppTargetEvidence[] = [];
    for (let folder = parentFolder(file); ; folder = parentFolder(folder)) {
      const pathInApp = folder === "" ? file : file.slice(folder.length + 1);
      const evidence = await this.readApps(folder);
      const strong = evidence.filter(isStrong);
      if (strong.length > 0) {
        return narrowToTouchedPart(strong, pathInApp);
      }
      const page = evidence.filter((entry) => entry.kind === AppTargetEvidenceKindEnum.StaticPage);
      if (page.length > 0 && !BUNDLED_PAGE_FOLDER_PATTERN.test(folder)) {
        return page;
      }
      if (fallback.length === 0) {
        fallback = evidence.filter((entry) => entry.kind === AppTargetEvidenceKindEnum.SwiftPackage);
      }
      if (folder === "") {
        return fallback;
      }
    }
  }

  /** Level by level, so the apps nearest the root are found first; stops once both targets are found. */
  async scanRepository(): Promise<IRepositoryScan> {
    const evidence: IAppTargetEvidence[] = [];
    let level = [""];
    let scannedCount = 0;
    for (let depth = 0; depth <= MAX_SCAN_DEPTH && level.length > 0; depth++) {
      const nextLevel: string[] = [];
      for (let start = 0; start < level.length; start += SCAN_CONCURRENCY) {
        if (scannedCount >= MAX_SCANNED_FOLDERS) {
          return { evidence: this.preferStrong(evidence), isCutShort: true };
        }
        const batch = level.slice(start, start + SCAN_CONCURRENCY);
        scannedCount += batch.length;
        for (const found of await Promise.all(batch.map((folder) => this.scanFolder(folder)))) {
          evidence.push(...found.evidence);
          nextLevel.push(...found.children);
        }
        const strongTargets = new Set(evidence.filter(isStrong).flatMap((entry) => entry.targets));
        if (Object.values(AppTargetEnum).every((target) => strongTargets.has(target))) {
          return { evidence: this.preferStrong(evidence), isCutShort: false };
        }
      }
      level = nextLevel;
    }
    return { evidence: this.preferStrong(evidence), isCutShort: false };
  }

  private preferStrong(evidence: IAppTargetEvidence[]): IAppTargetEvidence[] {
    const strong = evidence.filter(isStrong);
    return strong.length > 0 ? strong : evidence;
  }

  private async scanFolder(folder: string): Promise<{ evidence: IAppTargetEvidence[]; children: string[] }> {
    const evidence = await this.readApps(folder);
    const isPartFolder = (name: string): boolean =>
      evidence.some(isCrossPlatform) && CROSS_PLATFORM_PART_TARGETS.has(name);
    const children = (await this.folders.list(folder)).folders.filter(
      (name) => isScannableFolderName(name) && !SCAN_ONLY_IGNORED_FOLDER_NAMES.has(name) && !isPartFolder(name),
    );
    return { evidence: evidence, children: children.map((name) => joinPath(folder, name)) };
  }

  private readApps(folder: string): Promise<IAppTargetEvidence[]> {
    let apps = this.apps.get(folder);
    if (apps === undefined) {
      apps = Promise.all([
        readAppleApps(this.folders, folder),
        readCrossPlatformAndWebApps(this.folders, folder),
      ]).then((found) => found.flat());
      this.apps.set(folder, apps);
    }
    return apps;
  }
}
