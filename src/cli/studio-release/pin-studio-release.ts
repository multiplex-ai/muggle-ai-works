import { appendFileSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

import { PLATFORM_KEY_BY_ASSET_FILE_NAME } from "../../../scripts/verify-electron-release-checksums.mjs";
import { GITHUB_STEP_SUMMARY_ENV_VAR, GITHUB_TOKEN_ENV_VAR, STUDIO_PIN_OVERRIDE_ENV_VAR } from "./constants.js";
import { fetchStudioReleases } from "./newest-release.js";
import { applyStudioPin, renderStudioPinSummary, resolveStudioPin } from "./studio-pin.js";
import type { IStudioReleaseStream } from "./types.js";

interface IPackageManifest {
  muggleConfig: {
    electronAppVersion: string;
    downloadBaseUrl: string;
    electronAppSignedFromVersion: string;
  };
}

interface IRuntimeTargetsConfig {
  streams: Record<string, { electronAppReleaseTagPrefix: string }>;
}

/**
 * Rewrite the repository's package.json to pin the newest Studio complete on every stream, for the package a publish packs.
 * Run from the repository root; reads `MUGGLE_STUDIO_PIN_VERSION` to hold a version instead, and `GITHUB_TOKEN` when set.
 * @throws Error when the release list or a checksums file cannot be read, or no version qualifies.
 */
export async function pinStudioRelease (): Promise<void> {
  const packageJsonPath = join(process.cwd(), "package.json");
  const packageJsonText = readFileSync(packageJsonPath, "utf-8");
  const packageJson = JSON.parse(packageJsonText) as Record<string, unknown> & IPackageManifest;
  const runtimeTargets = JSON.parse(readFileSync(join(process.cwd(), "config", "runtime-targets.json"), "utf-8")) as IRuntimeTargetsConfig;

  const streams: IStudioReleaseStream[] = Object.entries(runtimeTargets.streams).map(([name, stream]) => ({
    name: name,
    releaseTagPrefix: stream.electronAppReleaseTagPrefix,
  }));
  const { electronAppVersion, downloadBaseUrl, electronAppSignedFromVersion } = packageJson.muggleConfig;

  const studioPin = await resolveStudioPin({
    releases: await fetchStudioReleases(process.env[GITHUB_TOKEN_ENV_VAR]),
    streams: streams,
    platformKeyByArchiveName: PLATFORM_KEY_BY_ASSET_FILE_NAME,
    signedFromVersion: electronAppSignedFromVersion,
    committedVersion: electronAppVersion,
    overrideVersion: process.env[STUDIO_PIN_OVERRIDE_ENV_VAR]?.trim() || null,
    readChecksumsFile: async (releaseTag) => {
      const checksumsUrl = `${downloadBaseUrl}/${releaseTag}/checksums.txt`;
      const response = await fetch(checksumsUrl);
      if (!response.ok) {
        throw new Error(`checksums.txt for ${releaseTag} returned ${response.status} ${response.statusText} (${checksumsUrl}).`);
      }
      return response.text();
    },
  });

  writeFileSync(packageJsonPath, `${JSON.stringify(applyStudioPin({ packageJson: packageJson, studioPin: studioPin }), null, 2)}\n`);

  const summary = renderStudioPinSummary({ committedVersion: electronAppVersion, studioPin: studioPin });
  console.log(summary);
  const summaryPath = process.env[GITHUB_STEP_SUMMARY_ENV_VAR];
  if (summaryPath) {
    appendFileSync(summaryPath, summary);
  }
}

pinStudioRelease().catch((error: unknown) => {
  console.error(`Studio pin failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
