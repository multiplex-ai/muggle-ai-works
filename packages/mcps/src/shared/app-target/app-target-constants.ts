/** Names and limits the app target detector reads by. */

import { AppTargetEnum, AppTargetEvidenceKindEnum } from "./app-target-types.js";

/** Most folders one repository scan reads, so a very large repository still answers quickly. */
export const MAX_SCANNED_FOLDERS = 10_000;

/** Deepest folder level a repository scan reads. */
export const MAX_SCAN_DEPTH = 7;

export const SCAN_CONCURRENCY = 32;

/** Deepest folder level searched for a project's `.xcconfig` files. */
export const MAX_XCCONFIG_DEPTH = 3;

/** Most evidence entries a reason names. */
export const MAX_REASON_ENTRIES = 3;

/** Dependency and build folders, in lower case. */
export const IGNORED_FOLDER_NAMES: ReadonlySet<string> = new Set([
  ".build",
  ".dart_tool",
  ".expo",
  ".git",
  ".gradle",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".turbo",
  ".venv",
  "__pycache__",
  "bower_components",
  "build",
  "carthage",
  "coverage",
  "deriveddata",
  "dist",
  "node_modules",
  "out",
  "pods",
  "sourcepackages",
  "target",
  "vendor",
  "venv",
]);

/** Test data is not the repository's app, though a change inside it still counts. */
export const SCAN_ONLY_IGNORED_FOLDER_NAMES: ReadonlySet<string> = new Set(["__fixtures__", "fixtures", "testdata"]);

/** Folders that are really one file, such as a built app or an asset catalog. */
export const BUNDLE_FOLDER_PATTERN =
  /\.(app|appex|bundle|framework|lproj|xcarchive|xcassets|xcframework|xcodeproj|xcworkspace)$/i;

/** Changed files that say little about which app changed. */
export const SUPPORTING_FILE_PATTERN =
  /(^|\/)(\.[^/]+\/.*|\.[^/]+|[^/]+\.md|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/i;

/** Folders whose pages ship inside another app. */
export const BUNDLED_PAGE_FOLDER_PATTERN = /(^|\/)(assets|resources|[^/]+\.(bundle|lproj))(\/|$)/i;

export const INFO_PLIST_PATTERN = /(^|[-_. ])Info([-_ ][^.]*)?\.plist$/i;
export const BUILD_SCRIPT_PATTERN = /(\.(sh|bash|zsh|command)|^Makefile)$/i;
export const IOS_PROJECT_FOLDER_PATTERN = /\.(xcodeproj|xcworkspace)$/i;
export const IOS_PROJECT_FILE_NAMES: readonly string[] = ["Podfile", "project.yml", "project.yaml"];

export const WEB_CONFIG_FILE_PATTERN =
  /^(angular\.json|((electron\.)?vite|next|nuxt|astro|svelte|gatsby|remix|vue|quasar)[.-]config\.[cm]?[jt]s)$/i;

/** Dependencies only a web front end installs for itself. */
export const WEB_FRONT_END_DEPENDENCIES: readonly string[] = [
  "@angular/core",
  "@builder.io/qwik",
  "@remix-run/react",
  "@sveltejs/kit",
  "astro",
  "ember-source",
  "gatsby",
  "lit",
  "next",
  "nuxt",
  "preact",
  "react-dom",
  "react-scripts",
  "solid-js",
  "svelte",
  "vue",
];

/** Entry files of server-rendered web frameworks: Django, Laravel and Rack. */
export const WEB_SERVER_FILE_NAMES: readonly string[] = ["manage.py", "artisan", "config.ru"];

export const EXPO_CONFIG_FILE_PATTERN = /^app\.(json|config\.(json|[cm]?[jt]s))$/i;
export const METRO_CONFIG_FILE_PATTERN = /^metro\.config\.[cm]?[jt]s(on)?$/i;

export const CROSS_PLATFORM_KINDS: ReadonlySet<AppTargetEvidenceKindEnum> = new Set([
  AppTargetEvidenceKindEnum.Expo,
  AppTargetEvidenceKindEnum.Flutter,
  AppTargetEvidenceKindEnum.ReactNative,
]);

/** Evidence too thin to decide while any real app is present: a library, a lone page, or what may be a bare API. */
export const WEAK_EVIDENCE_KINDS: ReadonlySet<AppTargetEvidenceKindEnum> = new Set([
  AppTargetEvidenceKindEnum.StaticPage,
  AppTargetEvidenceKindEnum.SwiftPackage,
  AppTargetEvidenceKindEnum.WebServer,
]);

/** Platform folders and file suffixes of a cross-platform project, and the targets a change there touches. */
export const CROSS_PLATFORM_PART_TARGETS: ReadonlyMap<string, readonly AppTargetEnum[]> = new Map([
  ["ios", [AppTargetEnum.Ios]],
  ["web", [AppTargetEnum.Web]],
  ["android", []],
  ["linux", []],
  ["macos", []],
  ["windows", []],
]);

export const TARGETS_BY_NAME: ReadonlyMap<string, AppTargetEnum[]> = new Map([
  ["ios", [AppTargetEnum.Ios]],
  ["web", [AppTargetEnum.Web]],
  ["both", [AppTargetEnum.Ios, AppTargetEnum.Web]],
]);

export const NAMED_URL_PATTERN = /^(https?:\/\/\S+|[\w.-]+:\d+(\/\S*)?|localhost(\/\S*)?)$/i;
export const NAMED_APP_BUNDLE_PATTERN = /\.(app|ipa|app\.zip|app\.tar\.gz)[\\/]*$/i;

export const TARGET_LABELS: Record<AppTargetEnum, string> = {
  [AppTargetEnum.Ios]: "iOS app",
  [AppTargetEnum.Web]: "Web app",
};
export const BOTH_TARGETS_LABEL = "iOS and web apps";

export const EVIDENCE_LABELS: Record<AppTargetEvidenceKindEnum, string> = {
  [AppTargetEvidenceKindEnum.UserNamed]: "named by you",
  [AppTargetEvidenceKindEnum.XcodeProject]: "Xcode project",
  [AppTargetEvidenceKindEnum.XcodeWorkspace]: "Xcode workspace",
  [AppTargetEvidenceKindEnum.InfoPlist]: "app manifest",
  [AppTargetEvidenceKindEnum.SwiftPackage]: "Swift package",
  [AppTargetEvidenceKindEnum.XcodeGenConfig]: "XcodeGen project",
  [AppTargetEvidenceKindEnum.TuistConfig]: "Tuist project",
  [AppTargetEvidenceKindEnum.ReactNative]: "React Native project",
  [AppTargetEvidenceKindEnum.Expo]: "Expo project",
  [AppTargetEvidenceKindEnum.Flutter]: "Flutter project",
  [AppTargetEvidenceKindEnum.WebFrontEnd]: "web front end",
  [AppTargetEvidenceKindEnum.StaticPage]: "web page",
  [AppTargetEvidenceKindEnum.WebServer]: "web server",
};
