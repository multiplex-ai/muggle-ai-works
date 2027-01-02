/** Types for the app target detector at {@link ./app-target.ts}. */

/** A kind of app Muggle can test. */
export enum AppTargetEnum {
  Ios = "ios",
  Web = "web",
}

export enum AppTargetOutcomeEnum {
  Detected = "detected",
  /** Nothing settles the target, so the user has to name it. */
  Ask = "ask",
}

export enum AppTargetEvidenceKindEnum {
  UserNamed = "user-named",
  XcodeProject = "xcode-project",
  XcodeWorkspace = "xcode-workspace",
  InfoPlist = "info-plist",
  SwiftPackage = "swift-package",
  XcodeGenConfig = "xcodegen-config",
  TuistConfig = "tuist-config",
  ReactNative = "react-native",
  Expo = "expo",
  Flutter = "flutter",
  WebFrontEnd = "web-front-end",
  StaticPage = "static-page",
  WebServer = "web-server",
}

export interface IAppTargetEvidence {
  kind: AppTargetEvidenceKindEnum;
  /** Path relative to the repository root, with forward slashes; for a user-named target, what the user gave. */
  path: string;
  /** Empty for an app that is neither web nor iOS, such as a macOS app. */
  targets: AppTargetEnum[];
}

export interface IAppTargetRequest {
  repositoryRoot: string;
  /** Changed files, absolute or relative to the repository root. */
  changedFiles: string[];
  /** What the user asked to test: `ios`, `web`, `both`, a URL, or a path to an app bundle. */
  namedTarget?: string;
}

export interface IDetectedAppTarget {
  outcome: AppTargetOutcomeEnum.Detected;
  /** Never empty; iOS first. */
  targets: AppTargetEnum[];
  evidence: IAppTargetEvidence[];
  /** One line to show the user. */
  reason: string;
}

export interface IUndecidedAppTarget {
  outcome: AppTargetOutcomeEnum.Ask;
  /** Apps found that are neither web nor iOS. */
  evidence: IAppTargetEvidence[];
  /** One line to show the user. */
  reason: string;
}

export type AppTargetDetection = IDetectedAppTarget | IUndecidedAppTarget;

/** The platform an Apple project file builds for. */
export enum ApplePlatformEnum {
  Ios = "ios",
  Other = "other",
  Unknown = "unknown",
}

/** The entries of one folder, by name. */
export interface IFolderListing {
  files: string[];
  folders: string[];
}

/** What a property list says about the platform it is for. */
export interface IPlatformPropertyList {
  isIphoneRequired: boolean;
  supportedPlatforms: string[];
}

export interface IRepositoryScan {
  evidence: IAppTargetEvidence[];
  /** True when the folder limit ended the scan early. */
  isCutShort: boolean;
}
