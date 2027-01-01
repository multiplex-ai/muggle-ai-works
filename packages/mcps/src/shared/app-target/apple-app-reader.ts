/** Finds the Apple projects and app manifests in one folder, and whether they are for iOS. */

import { posix } from "node:path";

import { BUILD_SCRIPT_PATTERN, INFO_PLIST_PATTERN, MAX_XCCONFIG_DEPTH } from "./app-target-constants.js";
import {
  ApplePlatformEnum,
  AppTargetEnum,
  AppTargetEvidenceKindEnum,
  type IAppTargetEvidence,
} from "./app-target-types.js";
import { isIosPropertyList } from "./property-list-reader.js";
import { isIgnoredFolderName, isScannableFolderName, joinPath, type RepositoryFolders } from "./repository-folders.js";

function settingValues(settings: string, name: string): string[] {
  return [...settings.matchAll(new RegExp(`\\b${name}\\s*=\\s*"?([^";\\n]+)`, "g"))].map((match) => match[1].trim());
}

/** Xcode leaves the iOS deployment target behind when iOS is removed, so it only counts when nothing else names a platform. */
function platformOfBuildSettings(settings: string): ApplePlatformEnum {
  const named = [...settingValues(settings, "SDKROOT"), ...settingValues(settings, "SUPPORTED_PLATFORMS")].filter(
    (value) => value !== "auto" && !value.startsWith("$"),
  );
  if (named.some((value) => value.includes("iphone"))) {
    return ApplePlatformEnum.Ios;
  }
  if (named.length > 0) {
    return ApplePlatformEnum.Other;
  }
  if (settingValues(settings, "IPHONEOS_DEPLOYMENT_TARGET").length > 0) {
    return ApplePlatformEnum.Ios;
  }
  return /\b(MACOSX|TVOS|WATCHOS|XROS)_DEPLOYMENT_TARGET\b/.test(settings)
    ? ApplePlatformEnum.Other
    : ApplePlatformEnum.Unknown;
}

function combinePlatforms(platforms: ApplePlatformEnum[]): ApplePlatformEnum {
  return (
    [ApplePlatformEnum.Ios, ApplePlatformEnum.Other].find((platform) => platforms.includes(platform)) ??
    ApplePlatformEnum.Unknown
  );
}

async function readXcconfigs(folders: RepositoryFolders, folder: string, depth: number): Promise<string> {
  const listing = await folders.list(folder);
  const texts: string[] = [];
  for (const file of listing.files.filter((name) => name.endsWith(".xcconfig"))) {
    texts.push((await folders.readText(joinPath(folder, file))).replace(/\/\/.*$/gm, ""));
  }
  if (depth < MAX_XCCONFIG_DEPTH) {
    for (const child of listing.folders.filter(isScannableFolderName)) {
      texts.push(await readXcconfigs(folders, joinPath(folder, child), depth + 1));
    }
  }
  return texts.join("\n");
}

async function platformOfXcodeProject(folders: RepositoryFolders, projectPath: string): Promise<ApplePlatformEnum> {
  const project = await folders.readText(`${projectPath}/project.pbxproj`);
  const platform = platformOfBuildSettings(project);
  if (platform !== ApplePlatformEnum.Unknown || !project.includes(".xcconfig")) {
    return platform;
  }
  const projectFolder = posix.dirname(projectPath);
  return platformOfBuildSettings(await readXcconfigs(folders, projectFolder === "." ? "" : projectFolder, 0));
}

async function platformOfWorkspace(
  folders: RepositoryFolders,
  folder: string,
  workspacePath: string,
): Promise<ApplePlatformEnum> {
  const workspace = await folders.readText(`${workspacePath}/contents.xcworkspacedata`);
  const platforms: ApplePlatformEnum[] = [];
  for (const match of workspace.matchAll(/location\s*=\s*"(?:group|container):([^"]+\.xcodeproj)"/g)) {
    const projectPath = posix.join(folder, match[1]);
    if (!projectPath.startsWith("../") && !projectPath.split("/").some(isIgnoredFolderName)) {
      platforms.push(await platformOfXcodeProject(folders, projectPath));
    }
  }
  return combinePlatforms(platforms);
}

function withoutSwiftComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

/** A plain package names only the platforms it supports, so one without iOS says nothing about the app around it. */
function platformOfSwiftPackage(manifest: string): ApplePlatformEnum {
  return /\.(iOS|iOSApplication)\s*\(/.test(withoutSwiftComments(manifest))
    ? ApplePlatformEnum.Ios
    : ApplePlatformEnum.Unknown;
}

function platformOfTuistProject(manifest: string): ApplePlatformEnum {
  const source = withoutSwiftComments(manifest);
  if (!/\bProject\s*[.(]/.test(source)) {
    return ApplePlatformEnum.Unknown;
  }
  if (/\.(iOS|iPhone|iPad)\b/.test(source)) {
    return ApplePlatformEnum.Ios;
  }
  return /\.(macOS|mac|tvOS|appleTv|watchOS|appleWatch|visionOS|appleVision)\b/.test(source)
    ? ApplePlatformEnum.Other
    : ApplePlatformEnum.Unknown;
}

function platformOfXcodeGenProject(config: string): ApplePlatformEnum {
  const content = config.replace(/(^|\s)#.*$/gm, "");
  if (!/^(targets|targetTemplates):/m.test(content)) {
    return ApplePlatformEnum.Unknown;
  }
  // Each value ends where the next YAML key starts.
  const platforms = content
    .split(/\b(?:platform|supportedDestinations)\s*:/)
    .slice(1)
    .map((rest) => rest.split(/[\w-]+\s*:/, 1)[0]);
  if (platforms.some((value) => /\biOS\b/.test(value))) {
    return ApplePlatformEnum.Ios;
  }
  return platforms.some((value) => /\b(macOS|tvOS|watchOS|visionOS)\b/.test(value))
    ? ApplePlatformEnum.Other
    : ApplePlatformEnum.Unknown;
}

async function findIosPropertyLists(folders: RepositoryFolders, folder: string): Promise<string[]> {
  const paths: string[] = [];
  for (const file of (await folders.list(folder)).files.filter((name) => INFO_PLIST_PATTERN.test(name))) {
    const data = await folders.readBytes(joinPath(folder, file));
    if (data !== null && isIosPropertyList(data)) {
      paths.push(joinPath(folder, file));
    }
  }
  return paths;
}

/** A project built straight with `swiftc` keeps its app one folder below the build script. */
async function findScriptBuiltPropertyLists(folders: RepositoryFolders, folder: string): Promise<string[]> {
  const listing = await folders.list(folder);
  let isSwiftBuilt = false;
  for (const file of listing.files.filter((name) => BUILD_SCRIPT_PATTERN.test(name))) {
    isSwiftBuilt ||= /\bswiftc\b/.test(await folders.readText(joinPath(folder, file)));
  }
  const paths: string[] = [];
  for (const child of isSwiftBuilt ? listing.folders.filter(isScannableFolderName) : []) {
    paths.push(...(await findIosPropertyLists(folders, joinPath(folder, child))));
  }
  return paths;
}

export async function readAppleApps(folders: RepositoryFolders, folder: string): Promise<IAppTargetEvidence[]> {
  const listing = await folders.list(folder);
  const evidence: IAppTargetEvidence[] = [];
  const add = (kind: AppTargetEvidenceKindEnum, path: string, platform: ApplePlatformEnum): void => {
    if (platform !== ApplePlatformEnum.Unknown) {
      evidence.push({ kind: kind, path: path, targets: platform === ApplePlatformEnum.Ios ? [AppTargetEnum.Ios] : [] });
    }
  };

  const projects = listing.folders.filter((name) => name.endsWith(".xcodeproj"));
  for (const project of projects) {
    const path = joinPath(folder, project);
    add(AppTargetEvidenceKindEnum.XcodeProject, path, await platformOfXcodeProject(folders, path));
  }
  for (const workspace of listing.folders.filter((name) => projects.length === 0 && name.endsWith(".xcworkspace"))) {
    const path = joinPath(folder, workspace);
    add(AppTargetEvidenceKindEnum.XcodeWorkspace, path, await platformOfWorkspace(folders, folder, path));
  }
  for (const file of listing.files) {
    const path = joinPath(folder, file);
    if (file === "Package.swift") {
      add(AppTargetEvidenceKindEnum.SwiftPackage, path, platformOfSwiftPackage(await folders.readText(path)));
    } else if (file === "Project.swift") {
      add(AppTargetEvidenceKindEnum.TuistConfig, path, platformOfTuistProject(await folders.readText(path)));
    } else if (file === "project.yml" || file === "project.yaml") {
      add(AppTargetEvidenceKindEnum.XcodeGenConfig, path, platformOfXcodeGenProject(await folders.readText(path)));
    }
  }
  const propertyLists = [
    ...(await findIosPropertyLists(folders, folder)),
    ...(await findScriptBuiltPropertyLists(folders, folder)),
  ];
  for (const path of propertyLists) {
    add(AppTargetEvidenceKindEnum.InfoPlist, path, ApplePlatformEnum.Ios);
  }
  return evidence;
}
