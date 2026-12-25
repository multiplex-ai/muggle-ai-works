import { describe, expect, it } from "vitest";

import { applyStudioPin, renderStudioPinSummary, resolveStudioPin } from "../../../cli/studio-release/studio-pin.js";
import {
  GitHubReleaseAssetState,
  StudioPinSource,
  type IGitHubRelease,
  type IResolveStudioPinParams,
} from "../../../cli/studio-release/types.js";

const PLATFORM_KEY_BY_ARCHIVE_NAME: Record<string, string> = {
  "MuggleAI-darwin-arm64.zip": "darwin-arm64",
  "MuggleAI-linux-x64.zip": "linux-x64",
};
const STREAMS = [
  { name: "production", releaseTagPrefix: "electron-app-v" },
  { name: "staging", releaseTagPrefix: "electron-app-staging-v" },
];
const SIGNED_FROM_VERSION = "1.10.0";

function buildCompleteRelease (tag: string): IGitHubRelease {
  const assetNames = Object.keys(PLATFORM_KEY_BY_ARCHIVE_NAME).flatMap((archiveName) => [archiveName, `${archiveName}.sigstore.json`]);
  return {
    tag_name: tag,
    draft: false,
    assets: [...assetNames, "checksums.txt"].map((name) => ({ name: name, state: GitHubReleaseAssetState.Uploaded })),
  };
}

function buildPairedReleases (version: string): IGitHubRelease[] {
  return STREAMS.map((stream) => buildCompleteRelease(`${stream.releaseTagPrefix}${version}`));
}

/** A checksum per archive that encodes its tag, so a test can tell which release a pinned value came from. */
function buildChecksumsFile (releaseTag: string): string {
  return Object.keys(PLATFORM_KEY_BY_ARCHIVE_NAME)
    .map((archiveName) => `${checksumFor(releaseTag, archiveName)}  ${archiveName}`)
    .join("\n");
}

function checksumFor (releaseTag: string, archiveName: string): string {
  let seed = 0;
  for (const character of `${releaseTag}/${archiveName}`) {
    seed = (seed * 31 + character.charCodeAt(0)) >>> 0;
  }
  return seed.toString(16).padStart(8, "0").repeat(8);
}

function buildParams (overrides: Partial<IResolveStudioPinParams>): IResolveStudioPinParams {
  return {
    releases: [],
    streams: STREAMS,
    platformKeyByArchiveName: PLATFORM_KEY_BY_ARCHIVE_NAME,
    signedFromVersion: SIGNED_FROM_VERSION,
    committedVersion: "1.25.11",
    overrideVersion: null,
    readChecksumsFile: async (releaseTag) => buildChecksumsFile(releaseTag),
    ...overrides,
  };
}

describe("resolveStudioPin", () => {
  it("moves a stale committed pin to the newest complete release, with that release's checksums", async () => {
    const studioPin = await resolveStudioPin(buildParams({
      releases: [...buildPairedReleases("1.25.11"), ...buildPairedReleases("1.39.2")],
    }));

    expect(studioPin.version).toBe("1.39.2");
    expect(studioPin.source).toBe(StudioPinSource.NewestRelease);
    expect(studioPin.checksumsByStream).toEqual({
      production: {
        "darwin-arm64": checksumFor("electron-app-v1.39.2", "MuggleAI-darwin-arm64.zip"),
        "linux-x64": checksumFor("electron-app-v1.39.2", "MuggleAI-linux-x64.zip"),
      },
      staging: {
        "darwin-arm64": checksumFor("electron-app-staging-v1.39.2", "MuggleAI-darwin-arm64.zip"),
        "linux-x64": checksumFor("electron-app-staging-v1.39.2", "MuggleAI-linux-x64.zip"),
      },
    });
  });

  it("picks by semantic version, not by the order GitHub lists releases", async () => {
    const studioPin = await resolveStudioPin(buildParams({
      releases: [...buildPairedReleases("1.39.2"), ...buildPairedReleases("1.100.0"), ...buildPairedReleases("1.9.0")],
    }));

    expect(studioPin.version).toBe("1.100.0");
  });

  it("passes over a version whose staging release lacks an archive", async () => {
    const incompleteStaging = buildCompleteRelease("electron-app-staging-v1.40.0");
    incompleteStaging.assets = incompleteStaging.assets.filter((asset) => asset.name !== "MuggleAI-linux-x64.zip");

    const studioPin = await resolveStudioPin(buildParams({
      releases: [...buildPairedReleases("1.39.2"), buildCompleteRelease("electron-app-v1.40.0"), incompleteStaging],
    }));

    expect(studioPin.version).toBe("1.39.2");
  });

  it("passes over a version released on one stream only", async () => {
    const studioPin = await resolveStudioPin(buildParams({
      releases: [...buildPairedReleases("1.39.2"), buildCompleteRelease("electron-app-v1.40.0")],
    }));

    expect(studioPin.version).toBe("1.39.2");
  });

  it("passes over a draft and an asset still uploading", async () => {
    const draft = { ...buildCompleteRelease("electron-app-v1.41.0"), draft: true };
    const uploading = buildCompleteRelease("electron-app-staging-v1.40.0");
    uploading.assets = uploading.assets.map((asset) => ({ ...asset, state: GitHubReleaseAssetState.Open }));

    const studioPin = await resolveStudioPin(buildParams({
      releases: [
        ...buildPairedReleases("1.39.2"),
        draft,
        buildCompleteRelease("electron-app-staging-v1.41.0"),
        buildCompleteRelease("electron-app-v1.40.0"),
        uploading,
      ],
    }));

    expect(studioPin.version).toBe("1.39.2");
  });

  it("keeps a committed pin newer than every complete release", async () => {
    const studioPin = await resolveStudioPin(buildParams({
      committedVersion: "1.40.0",
      releases: [...buildPairedReleases("1.39.2"), ...buildPairedReleases("1.40.0")],
    }));

    expect(studioPin.version).toBe("1.40.0");
    expect(studioPin.source).toBe(StudioPinSource.CommittedPin);
  });

  it("holds an override version older than the newest release", async () => {
    const studioPin = await resolveStudioPin(buildParams({
      overrideVersion: "1.38.9",
      releases: [...buildPairedReleases("1.38.9"), ...buildPairedReleases("1.39.2")],
    }));

    expect(studioPin.version).toBe("1.38.9");
    expect(studioPin.source).toBe(StudioPinSource.Override);
    expect(studioPin.checksumsByStream.production["linux-x64"]).toBe(checksumFor("electron-app-v1.38.9", "MuggleAI-linux-x64.zip"));
  });

  it("refuses an override version that is not complete on every stream", async () => {
    await expect(resolveStudioPin(buildParams({
      overrideVersion: "1.40.0",
      releases: [...buildPairedReleases("1.39.2"), buildCompleteRelease("electron-app-v1.40.0")],
    }))).rejects.toThrow("1.40.0");
  });

  it("fails when no version is complete on every stream", async () => {
    await expect(resolveStudioPin(buildParams({
      releases: [buildCompleteRelease("electron-app-v1.39.2")],
    }))).rejects.toThrow("No Studio version");
  });

  it("fails when a checksums file lacks an archive's entry", async () => {
    await expect(resolveStudioPin(buildParams({
      releases: buildPairedReleases("1.39.2"),
      readChecksumsFile: async (releaseTag) => buildChecksumsFile(releaseTag).split("\n")[0],
    }))).rejects.toThrow("MuggleAI-linux-x64.zip");
  });

  it("fails when a checksums file cannot be read", async () => {
    await expect(resolveStudioPin(buildParams({
      releases: buildPairedReleases("1.39.2"),
      readChecksumsFile: async () => {
        throw new Error("checksums.txt for electron-app-staging-v1.39.2 returned 404");
      },
    }))).rejects.toThrow("404");
  });
});

describe("applyStudioPin", () => {
  const studioPin = {
    version: "1.39.2",
    source: StudioPinSource.NewestRelease,
    checksumsByStream: { production: { "linux-x64": "a".repeat(64) }, staging: { "linux-x64": "b".repeat(64) } },
  };

  it("writes the version and every stream's checksums and keeps the rest of muggleConfig", () => {
    const packageJson = {
      name: "@muggleai/works",
      muggleConfig: { electronAppVersion: "1.25.11", downloadBaseUrl: "https://example.test", checksumsByStream: { production: { "linux-x64": "c".repeat(64) } } },
    };

    expect(applyStudioPin({ packageJson: packageJson, studioPin: studioPin })).toEqual({
      name: "@muggleai/works",
      muggleConfig: { electronAppVersion: "1.39.2", downloadBaseUrl: "https://example.test", checksumsByStream: studioPin.checksumsByStream },
    });
  });

  it("leaves the parsed package.json it was given unchanged", () => {
    const packageJson = { muggleConfig: { electronAppVersion: "1.25.11" } };

    applyStudioPin({ packageJson: packageJson, studioPin: studioPin });

    expect(packageJson.muggleConfig.electronAppVersion).toBe("1.25.11");
  });
});

describe("renderStudioPinSummary", () => {
  it("names the shipped version, why it was chosen and the committed pin", () => {
    const summary = renderStudioPinSummary({
      committedVersion: "1.25.11",
      studioPin: { version: "1.39.2", source: StudioPinSource.NewestRelease, checksumsByStream: {} },
    });

    expect(summary).toContain("Ships Studio **1.39.2** (newest release complete on every stream); master pins 1.25.11.");
  });
});
