/** Upload state GitHub reports for a release asset. */
export enum GitHubReleaseAssetState {
  /** The upload finished, so the asset can be downloaded. */
  Uploaded = "uploaded",
  /** The upload is still in progress. */
  Open = "open",
}

/** A file attached to a GitHub release; only the fields the pick reads. */
export interface IGitHubReleaseAsset {
  name: string;
  state: GitHubReleaseAssetState;
}

/** A GitHub release as the releases API lists it; only the fields the pick reads. */
export interface IGitHubRelease {
  tag_name: string;
  draft: boolean;
  assets: IGitHubReleaseAsset[];
}

/** What a Studio release must satisfy to be installable on this machine. */
export interface IStudioReleaseRequirements {
  /** Tag prefix of the CLI's release lane, e.g. "electron-app-v" or "electron-app-staging-v". */
  releaseTagPrefix: string;
  /** This platform's archive, e.g. "MuggleAI-win32-x64.zip". */
  platformArchiveName: string;
  /** First Studio version published with a signature bundle. */
  signedFromVersion: string;
}

/** Inputs for choosing the newest installable Studio release from a list already read. */
export interface ISelectNewestInstallableVersionParams extends IStudioReleaseRequirements {
  releases: readonly IGitHubRelease[];
}

/** What a Studio version must satisfy to be pinned by a works publish: complete on every lane and platform. */
export interface IStudioReleaseCompleteness {
  /** Tag prefix of every release lane the package installs from, e.g. ["electron-app-v", "electron-app-staging-v"]. */
  releaseTagPrefixes: readonly string[];
  /** Every platform archive the package installs, e.g. "MuggleAI-linux-x64.zip". */
  platformArchiveNames: readonly string[];
  /** First Studio version published with a signature bundle. */
  signedFromVersion: string;
}

/** Inputs for choosing the newest Studio version complete on every lane and platform from a list already read. */
export interface ISelectNewestCompleteVersionParams extends IStudioReleaseCompleteness {
  releases: readonly IGitHubRelease[];
}

/** Inputs for asking whether one Studio version is complete on every lane and platform. */
export interface IIsCompleteVersionParams extends ISelectNewestCompleteVersionParams {
  version: string;
}

/** Why a publish pins the version it pins. */
export enum StudioPinSource {
  /** The newest version complete on every lane, newer than the committed pin. */
  NewestRelease = "newest-release",
  /** The committed pin, already as new as or newer than every complete release. */
  CommittedPin = "committed-pin",
  /** The version the publish was told to hold. */
  Override = "override",
}

/** The Studio a works package pins: one version and its published checksums per lane and platform. */
export interface IStudioPin {
  version: string;
  source: StudioPinSource;
  /**
   * Published SHA256 per release stream, then per platform key.
   * Output shape: `{ production: { "linux-x64": "5e6c…" }, staging: { "linux-x64": "a1b2…" } }`
   */
  checksumsByStream: Record<string, Record<string, string>>;
}

/** A release stream the package installs from, as the runtime targets config names it. */
export interface IStudioReleaseStream {
  /** Stream name, e.g. "production". */
  name: string;
  /** Its release tag prefix, e.g. "electron-app-v". */
  releaseTagPrefix: string;
}

/** Inputs for resolving the pin a works publish ships. */
export interface IResolveStudioPinParams {
  releases: readonly IGitHubRelease[];
  streams: readonly IStudioReleaseStream[];
  /** Platform archive file name to the platform key the pin is stored under. */
  platformKeyByArchiveName: Readonly<Record<string, string>>;
  signedFromVersion: string;
  /** The pin committed in package.json; the resolved pin is never older. */
  committedVersion: string;
  /** A version the publish must hold instead of resolving, or null. */
  overrideVersion: string | null;
  /** Reads a published checksums.txt for one release tag. */
  readChecksumsFile: (releaseTag: string) => Promise<string>;
}
