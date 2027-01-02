/** Finds the React Native, Expo, Flutter and web apps in one folder. */

import {
  EXPO_CONFIG_FILE_PATTERN,
  IOS_PROJECT_FILE_NAMES,
  IOS_PROJECT_FOLDER_PATTERN,
  METRO_CONFIG_FILE_PATTERN,
  WEB_CONFIG_FILE_PATTERN,
  WEB_FRONT_END_DEPENDENCIES,
  WEB_SERVER_FILE_NAMES,
} from "./app-target-constants.js";
import { AppTargetEnum, AppTargetEvidenceKindEnum, type IAppTargetEvidence } from "./app-target-types.js";
import { isJsonObject, joinPath, type RepositoryFolders } from "./repository-folders.js";

function dependencyNames(manifest: Record<string, unknown>, field: string): string[] {
  const dependencies = manifest[field];
  return isJsonObject(dependencies) ? Object.keys(dependencies) : [];
}

/** A framework that is also a peer dependency is there to build a library, not an app. */
function appDependencies(manifest: Record<string, unknown>): Set<string> {
  const peers = new Set(dependencyNames(manifest, "peerDependencies"));
  return new Set(
    [...dependencyNames(manifest, "dependencies"), ...dependencyNames(manifest, "devDependencies")].filter(
      (name) => !peers.has(name),
    ),
  );
}

async function hasIosProject(folders: RepositoryFolders, folder: string): Promise<boolean> {
  const listing = await folders.list(joinPath(folder, "ios"));
  return (
    listing.folders.some((name) => IOS_PROJECT_FOLDER_PATTERN.test(name)) ||
    listing.files.some((name) => IOS_PROJECT_FILE_NAMES.includes(name))
  );
}

/** @returns Null when the configuration does not list platforms. */
async function readExpoPlatforms(
  folders: RepositoryFolders,
  folder: string,
  configFiles: string[],
): Promise<string[] | null> {
  for (const file of configFiles) {
    const path = joinPath(folder, file);
    if (file.endsWith(".json")) {
      const config = await folders.readJsonObject(path);
      const expo = isJsonObject(config?.expo) ? config.expo : config;
      if (Array.isArray(expo?.platforms)) {
        return expo.platforms.filter((platform) => typeof platform === "string");
      }
    } else {
      const platforms = /\bplatforms["']?\s*:\s*\[([^\]]*)\]/.exec(await folders.readText(path));
      if (platforms !== null) {
        return [...platforms[1].matchAll(/["'](\w+)["']/g)].map((match) => match[1]);
      }
    }
  }
  return null;
}

async function readMobileJavaScriptApp(
  folders: RepositoryFolders,
  folder: string,
  dependencies: Set<string>,
): Promise<IAppTargetEvidence | null> {
  const { files } = await folders.list(folder);
  const expoConfigs = files.filter((name) => EXPO_CONFIG_FILE_PATTERN.test(name));
  const isWebInstalled = dependencies.has("react-native-web");

  if (dependencies.has("expo") && expoConfigs.length > 0) {
    const platforms = await readExpoPlatforms(folders, folder, expoConfigs);
    const targets: AppTargetEnum[] = [];
    if (platforms === null || platforms.includes("ios")) {
      targets.push(AppTargetEnum.Ios);
    }
    if (platforms === null ? isWebInstalled : platforms.includes("web")) {
      targets.push(AppTargetEnum.Web);
    }
    return { kind: AppTargetEvidenceKindEnum.Expo, path: joinPath(folder, expoConfigs[0]), targets: targets };
  }

  const metroConfig = files.find((name) => METRO_CONFIG_FILE_PATTERN.test(name));
  const isReactNative = dependencies.has("react-native") || metroConfig !== undefined;
  if (!isReactNative || !(await hasIosProject(folders, folder))) {
    return null;
  }
  return {
    kind: AppTargetEvidenceKindEnum.ReactNative,
    path: joinPath(folder, files.includes("package.json") ? "package.json" : (metroConfig ?? "")),
    targets: isWebInstalled ? [AppTargetEnum.Ios, AppTargetEnum.Web] : [AppTargetEnum.Ios],
  };
}

async function readFlutterApp(folders: RepositoryFolders, folder: string): Promise<IAppTargetEvidence | null> {
  const path = joinPath(folder, "pubspec.yaml");
  if (!/^\s+sdk:\s*["']?flutter\b/m.test(await folders.readText(path))) {
    return null;
  }
  const targets: AppTargetEnum[] = [];
  if (await hasIosProject(folders, folder)) {
    targets.push(AppTargetEnum.Ios);
  }
  if ((await folders.list(joinPath(folder, "web"))).files.includes("index.html")) {
    targets.push(AppTargetEnum.Web);
  }
  return { kind: AppTargetEvidenceKindEnum.Flutter, path: path, targets: targets };
}

/** A workspace root installs its members' frameworks, so its own dependencies do not make it an app. */
async function isWorkspaceRoot(
  folders: RepositoryFolders,
  folder: string,
  manifest: Record<string, unknown>,
): Promise<boolean> {
  return (
    manifest.workspaces !== undefined ||
    /^packages\s*:/m.test(await folders.readText(joinPath(folder, "pnpm-workspace.yaml")))
  );
}

export async function readCrossPlatformAndWebApps(
  folders: RepositoryFolders,
  folder: string,
): Promise<IAppTargetEvidence[]> {
  const { files } = await folders.list(folder);
  const evidence: IAppTargetEvidence[] = [];
  const addWeb = (kind: AppTargetEvidenceKindEnum, file: string): void => {
    evidence.push({ kind: kind, path: joinPath(folder, file), targets: [AppTargetEnum.Web] });
  };

  const manifest = files.includes("package.json")
    ? await folders.readJsonObject(joinPath(folder, "package.json"))
    : null;
  const dependencies = appDependencies(manifest ?? {});
  const mobileApp = await readMobileJavaScriptApp(folders, folder, dependencies);
  if (mobileApp !== null && mobileApp.targets.length > 0) {
    evidence.push(mobileApp);
  }
  const flutterApp = files.includes("pubspec.yaml") ? await readFlutterApp(folders, folder) : null;
  if (flutterApp !== null && flutterApp.targets.length > 0) {
    evidence.push(flutterApp);
  }

  const webConfig = files.find((name) => WEB_CONFIG_FILE_PATTERN.test(name));
  if (webConfig !== undefined) {
    addWeb(AppTargetEvidenceKindEnum.WebFrontEnd, webConfig);
  } else if (
    manifest !== null &&
    !dependencies.has("react-native") &&
    WEB_FRONT_END_DEPENDENCIES.some((name) => dependencies.has(name)) &&
    !(await isWorkspaceRoot(folders, folder, manifest))
  ) {
    addWeb(AppTargetEvidenceKindEnum.WebFrontEnd, "package.json");
  }
  if (files.includes("index.html")) {
    addWeb(AppTargetEvidenceKindEnum.StaticPage, "index.html");
  }
  const serverFile = files.find((name) => WEB_SERVER_FILE_NAMES.includes(name));
  if (serverFile !== undefined) {
    addWeb(AppTargetEvidenceKindEnum.WebServer, serverFile);
  }
  return evidence;
}
