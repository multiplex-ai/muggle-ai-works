import { compareVersions } from "../../../scripts/release-integrity/index.mjs";
import { findPublishedChecksum } from "../../../scripts/verify-electron-release-checksums.mjs";
import { STUDIO_PIN_SUMMARY_REASON_BY_SOURCE } from "./constants.js";
import { isCompleteVersion, selectNewestCompleteVersion } from "./newest-release.js";
import { StudioPinSource, type IResolveStudioPinParams, type IStudioPin, type IStudioReleaseCompleteness } from "./types.js";

/**
 * Resolve the Studio a works publish pins: the newest version complete on every stream, never older than the committed pin,
 * unless an override names the version to hold.
 * @param params - The release list, the streams and platforms the package covers, the committed pin and any override.
 * @returns The version, why it was chosen, and its published checksum for every stream and platform.
 * @throws Error when no version qualifies, the override is incomplete, or a checksums file is unreadable or lacks an archive.
 */
export async function resolveStudioPin (params: IResolveStudioPinParams): Promise<IStudioPin> {
  const completeness: IStudioReleaseCompleteness = {
    releaseTagPrefixes: params.streams.map((stream) => stream.releaseTagPrefix),
    platformArchiveNames: Object.keys(params.platformKeyByArchiveName),
    signedFromVersion: params.signedFromVersion,
  };
  const { version, source } = choosePinnedVersion({ params: params, completeness: completeness });

  const checksumsByStream: Record<string, Record<string, string>> = {};
  for (const stream of params.streams) {
    const releaseTag = `${stream.releaseTagPrefix}${version}`;
    const checksumsContent = await params.readChecksumsFile(releaseTag);
    checksumsByStream[stream.name] = readPlatformChecksums({
      checksumsContent: checksumsContent,
      releaseTag: releaseTag,
      platformKeyByArchiveName: params.platformKeyByArchiveName,
    });
  }

  return { version: version, source: source, checksumsByStream: checksumsByStream };
}

function choosePinnedVersion (input: { params: IResolveStudioPinParams; completeness: IStudioReleaseCompleteness }): { version: string; source: StudioPinSource } {
  const { params, completeness } = input;

  if (params.overrideVersion) {
    if (!isCompleteVersion({ ...completeness, releases: params.releases, version: params.overrideVersion })) {
      throw new Error(`Studio ${params.overrideVersion} was requested, but it is not complete on every stream (${completeness.releaseTagPrefixes.join(", ")}).`);
    }
    return { version: params.overrideVersion, source: StudioPinSource.Override };
  }

  const newestVersion = selectNewestCompleteVersion({ ...completeness, releases: params.releases });
  if (!newestVersion) {
    throw new Error(`No Studio version is complete on every stream (${completeness.releaseTagPrefixes.join(", ")}): each needs every platform archive, its signature bundle and checksums.txt.`);
  }

  // The committed pin is the floor: a publish never ships an older Studio than master already names.
  if (compareVersions(newestVersion, params.committedVersion) <= 0) {
    return { version: params.committedVersion, source: StudioPinSource.CommittedPin };
  }
  return { version: newestVersion, source: StudioPinSource.NewestRelease };
}

function readPlatformChecksums (input: {
  checksumsContent: string;
  releaseTag: string;
  platformKeyByArchiveName: Readonly<Record<string, string>>;
}): Record<string, string> {
  const platformChecksums: Record<string, string> = {};
  for (const [archiveName, platformKey] of Object.entries(input.platformKeyByArchiveName)) {
    const publishedChecksum = findPublishedChecksum({ checksumsContent: input.checksumsContent, assetFileName: archiveName });
    if (!publishedChecksum) {
      throw new Error(`checksums.txt of ${input.releaseTag} has no valid SHA256 entry for ${archiveName}.`);
    }
    platformChecksums[platformKey] = publishedChecksum;
  }
  return platformChecksums;
}

/**
 * Write a pin into a parsed package.json: its Studio version and every stream's checksums, leaving all else as it was.
 * @param input - The parsed package.json and the pin to write.
 * @returns A new package.json object; the input is not changed.
 */
export function applyStudioPin (input: { packageJson: Record<string, unknown>; studioPin: IStudioPin }): Record<string, unknown> {
  const muggleConfig = (input.packageJson.muggleConfig ?? {}) as Record<string, unknown>;
  return {
    ...input.packageJson,
    muggleConfig: {
      ...muggleConfig,
      electronAppVersion: input.studioPin.version,
      checksumsByStream: input.studioPin.checksumsByStream,
    },
  };
}

/**
 * Render the run summary that names the Studio a publish ships.
 * @param input - The pin committed on master and the pin written into the package.
 * @returns Markdown for the GitHub Actions run summary.
 */
export function renderStudioPinSummary (input: { committedVersion: string; studioPin: IStudioPin }): string {
  return [
    "### Studio pin",
    "",
    `Ships Studio **${input.studioPin.version}** (${STUDIO_PIN_SUMMARY_REASON_BY_SOURCE[input.studioPin.source]}); master pins ${input.committedVersion}.`,
    "",
  ].join("\n");
}
