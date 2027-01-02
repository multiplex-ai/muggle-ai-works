import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { join } from "path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";

const realFs = createRequire(import.meta.url)("fs") as typeof import("fs");

const fsState = vi.hoisted(() => ({
  existing: new Set<string>(),
  files: new Map<string, string>(),
  written: new Map<string, string>(),
}));

const mcpsMocks = vi.hoisted(() => ({
  buildElectronAppChecksumsUrl: vi.fn(() => "https://dl/checksums.txt"),
  buildElectronAppReleaseAssetUrl: vi.fn((p: { version: string }) => `https://dl/${p.version}/MuggleAI.zip`),
  calculateFileChecksum: vi.fn(async () => "exec-sum"),
  getDataDir: vi.fn(() => "/data"),
  getElectronAppDir: vi.fn((v: string) => `/data/electron-app/${v}`),
  getElectronAppReleaseTagPrefix: vi.fn(() => "electron-app-v"),
  getElectronAppVersion: vi.fn(() => "1.0.5"),
  getElectronAppSignedFromVersion: vi.fn(() => "1.10.0"),
  getReleaseSignerIdentityUri: vi.fn(
    () => "https://github.com/multiplex-ai/muggle-ai-teaching-service/.github/workflows/release-electron-app-reusable.yml@refs/heads/master",
  ),
  getPlatformKey: vi.fn(() => "win32-x64"),
  getLogger: vi.fn(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
  verifyFileChecksum: vi.fn(async () => ({ valid: true, expected: "e", actual: "e" })),
}));

const cleanupMock = vi.hoisted(() => ({
  cleanupOldVersions: vi.fn(() => ({ removed: [], freedBytes: 0 })),
  formatBytes: vi.fn((b: number) => `${b} B`),
}));

const childProcessMock = vi.hoisted(() => ({
  execFile: vi.fn((_c: string, _a: string[], _options: object, cb: (e: Error | null) => void) => cb(null)),
}));
const streamMock = vi.hoisted(() => ({ pipeline: vi.fn(async () => undefined) }));
const npmMock = vi.hoisted(() => ({
  runNpmCommand: vi.fn(
    async (_npmArguments: string[]): Promise<{ exitCode: number; stdout: string; stderr: string } | undefined> => undefined,
  ),
}));

const iosRefreshMock = vi.hoisted(() => ({ refreshIosSetupAfterUpgrade: vi.fn(async () => undefined) }));

const osMock = vi.hoisted(() => ({ platform: vi.fn(() => "win32") }));
const procArch = vi.hoisted(() => ({ value: "x64" }));

vi.mock("os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("os")>();
  return { ...actual, platform: osMock.platform };
});

const fsImpl = vi.hoisted(() => ({
  existsSync: vi.fn((p: string) => fsState.existing.has(p)),
  mkdirSync: vi.fn(),
  rmSync: vi.fn(),
  renameSync: vi.fn((from: string, to: string) => {
    // The mocked directories are written with forward slashes on every platform.
    const separator = process.platform === "win32" ? "\\" : "/";
    const movedPath = (trackedPath: string): string =>
      (to + trackedPath.slice(from.length)).split(/[\\/]/).join(separator);

    for (const existingPath of [...fsState.existing].filter((p) => p.startsWith(from))) {
      fsState.existing.delete(existingPath);
      fsState.existing.add(movedPath(existingPath));
    }
    for (const [writtenPath, content] of [...fsState.written].filter(([p]) => p.startsWith(from))) {
      fsState.written.delete(writtenPath);
      fsState.written.set(movedPath(writtenPath), content);
    }
  }),
  createWriteStream: vi.fn(() => ({ kind: "ws" })),
  writeFileSync: vi.fn((p: string, c: string) => fsState.written.set(p, c)),
  readFileSync: vi.fn((p: string) => fsState.files.get(p) ?? "{}"),
}));

vi.mock("fs", () => fsImpl);
vi.mock("child_process", () => childProcessMock);
vi.mock("stream/promises", () => streamMock);
vi.mock("../../cli/works-package/npm-command.js", () => npmMock);
vi.mock("../../cli/ios-setup/ios-upgrade-refresh.js", () => iosRefreshMock);
vi.mock("../../../packages/mcps/src/index.js", async () => ({
  ...mcpsMocks,
  ...(await vi.importActual<typeof import("../../../packages/mcps/src/shared/electron-app-executable.js")>(
    "../../../packages/mcps/src/shared/electron-app-executable.js",
  )),
}));
vi.mock("../../cli/cleanup.js", () => cleanupMock);

import {
  getEffectiveElectronAppVersion,
  upgradeCommand,
} from "../../cli/upgrade.js";

const VERSION_DIR_106 = "/data/electron-app/1.0.6";

/** Path of a file a version extracts, which lands in staging until the install is replaced. */
function stagedPath(version: string, ...segments: string[]): string {
  return join("/data", "studio-stage", version, ...segments);
}

const EXE_106 = stagedPath("1.0.6", "MuggleAI.exe");

function stubFetchSequence(responses: Array<Record<string, unknown>>): void {
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => responses[Math.min(i++, responses.length - 1)]),
  );
}

const STUDIO_ZIP_NAMES = [
  "MuggleAI-win32-x64.zip",
  "MuggleAI-darwin-x64.zip",
  "MuggleAI-darwin-arm64.zip",
  "MuggleAI-linux-x64.zip",
];

/** Every asset a complete Studio release publishes. */
const COMPLETE_RELEASE_ASSET_NAMES = [
  ...STUDIO_ZIP_NAMES,
  ...STUDIO_ZIP_NAMES.map((zipName) => `${zipName}.sigstore.json`),
  "checksums.txt",
  "checksums.txt.sigstore.json",
];

interface IReleaseFixture {
  tag_name: string;
  prerelease: boolean;
  draft: boolean;
  assets: Array<{ name: string; state: string }>;
}

/** A published release carrying every asset, unless the overrides narrow it. */
function releaseFixture(
  tagName: string,
  overrides: { draft?: boolean; prerelease?: boolean; assetNames?: string[]; openAssetNames?: string[] } = {},
): IReleaseFixture {
  const assetNames = overrides.assetNames ?? COMPLETE_RELEASE_ASSET_NAMES;
  const openAssetNames = new Set(overrides.openAssetNames ?? []);
  return {
    tag_name: tagName,
    prerelease: overrides.prerelease ?? tagName.includes("-staging-"),
    draft: overrides.draft ?? false,
    assets: assetNames.map((assetName) => ({
      name: assetName,
      state: openAssetNames.has(assetName) ? "open" : "uploaded",
    })),
  };
}

/** A complete release with the named assets left out. */
function releaseWithout(tagName: string, missingAssetNames: string[]): IReleaseFixture {
  return releaseFixture(tagName, {
    assetNames: COMPLETE_RELEASE_ASSET_NAMES.filter((assetName) => !missingAssetNames.includes(assetName)),
  });
}

/** One page of the releases API, linking to `nextPageUrl` when there is one. */
function releasesPageResponse(releases: IReleaseFixture[], nextPageUrl?: string): Record<string, unknown> {
  const linkHeader = nextPageUrl ? `<${nextPageUrl}>; rel="next", <${nextPageUrl}>; rel="last"` : null;
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: { get: (headerName: string) => (headerName === "link" ? linkHeader : null) },
    json: async () => releases,
  };
}

function releasesResponse(tags: string[]): Record<string, unknown> {
  return releasesPageResponse(tags.map((tag) => releaseFixture(tag)));
}

function laneReleasesResponse(
  releases: Array<{ tag_name: string; prerelease: boolean; draft: boolean }>,
): Record<string, unknown> {
  return releasesPageResponse(
    releases.map((release) => releaseFixture(release.tag_name, { draft: release.draft, prerelease: release.prerelease })),
  );
}

function downloadResponse(): Record<string, unknown> {
  return { ok: true, status: 200, statusText: "OK", body: { kind: "body" } };
}

/** checksums.txt covering every published asset name, so any mocked platform resolves. */
const checksumsResponse = () => ({
  ok: true,
  status: 200,
  statusText: "OK",
  text: async () =>
    [
      "MuggleAI-win32-x64.zip",
      "MuggleAI-darwin-x64.zip",
      "MuggleAI-darwin-arm64.zip",
      "MuggleAI-linux-x64.zip",
    ].map((name) => "a".repeat(64) + "  " + name).join("\n"),
});

describe("getEffectiveElectronAppVersion", () => {
  // getEffectiveElectronAppVersion reads the override via require("fs"), which
  // bypasses the ESM "fs" mock, so these scenarios use a real temp data dir.
  let realDataDir: string;

  beforeEach(() => {
    vi.clearAllMocks();
    fsState.existing.clear();
    fsState.files.clear();
    realDataDir = realFs.mkdtempSync(join(tmpdir(), "mgl-upgrade-"));
    mcpsMocks.getDataDir.mockReturnValue(realDataDir);
  });

  afterEach(() => {
    realFs.rmSync(realDataDir, { recursive: true, force: true });
    mcpsMocks.getDataDir.mockReturnValue("/data");
  });

  it("returns the bundled version when no override file exists", () => {
    expect(getEffectiveElectronAppVersion()).toBe("1.0.5");
  });

  it("returns the overridden version when the file is present and valid", () => {
    const overridePath = join(realDataDir, "electron-app-version-override.json");
    realFs.writeFileSync(overridePath,JSON.stringify({ version: "2.0.0" }));
    fsState.existing.add(overridePath);
    expect(getEffectiveElectronAppVersion()).toBe("2.0.0");
  });

  it("falls back to bundled version when the override file is malformed", () => {
    const overridePath = join(realDataDir, "electron-app-version-override.json");
    realFs.writeFileSync(overridePath,"{ not json");
    fsState.existing.add(overridePath);
    expect(getEffectiveElectronAppVersion()).toBe("1.0.5");
  });
});

describe("upgradeCommand", () => {
  let logSpy: ReturnType<typeof vi.spyOn>;
  let errSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  const originalArch = process.arch;

  beforeEach(() => {
    vi.clearAllMocks();
    fsState.existing.clear();
    fsState.files.clear();
    fsState.written.clear();
    osMock.platform.mockReturnValue("win32");
    procArch.value = "x64";
    Object.defineProperty(process, "arch", { get: () => procArch.value, configurable: true });
    mcpsMocks.verifyFileChecksum.mockResolvedValue({ valid: true, expected: "e", actual: "e" });
    mcpsMocks.getElectronAppReleaseTagPrefix.mockReturnValue("electron-app-v");
    cleanupMock.cleanupOldVersions.mockReturnValue({ removed: [], freedBytes: 0 });
    childProcessMock.execFile.mockImplementation((_c, _a, _options, cb) => cb(null));
    npmMock.runNpmCommand.mockImplementation(async () => undefined);
    logSpy =vi.spyOn(console, "log").mockImplementation(() => undefined);
    errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    exitSpy = vi.spyOn(process, "exit").mockImplementation(((): never => undefined as never));
  });

  afterEach(() => {
    logSpy.mockRestore();
    errSpy.mockRestore();
    exitSpy.mockRestore();
    vi.unstubAllGlobals();
    Object.defineProperty(process, "arch", { value: originalArch, configurable: true });
  });

  it("--check reports an available update without downloading", async () => {
    stubFetchSequence([releasesResponse(["electron-app-v1.0.9"])]);
    await upgradeCommand({ check: true });
    const out = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toContain("Latest version:  1.0.9");
    expect(out).toContain("Update available");
    expect(streamMock.pipeline).not.toHaveBeenCalled();
  });

  it("--check reports up-to-date when no newer release exists", async () => {
    stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
    await upgradeCommand({ check: true });
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("latest version");
  });

  it("does nothing when already latest and not forced", async () => {
    stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
    await upgradeCommand({});
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("already on the latest");
    expect(streamMock.pipeline).not.toHaveBeenCalled();
  });

  it("downloads and installs a newer release, then auto-cleans old versions", async () => {
    fsState.existing.add(EXE_106);
    cleanupMock.cleanupOldVersions.mockReturnValue({
      removed: [{ version: "1.0.3" }],
      freedBytes: 2048,
    } as never);
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      checksumsResponse(),
    ]);

    await upgradeCommand({});

    expect(streamMock.pipeline).toHaveBeenCalledOnce();
    expect(fsState.written.has(join(VERSION_DIR_106, ".install-metadata.json"))).toBe(true);
    const overridePath = join("/data", "electron-app-version-override.json");
    expect(JSON.parse(fsState.written.get(overridePath) ?? "{}").version).toBe("1.0.6");
    expect(cleanupMock.cleanupOldVersions).toHaveBeenCalledWith({ all: false });
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Cleaned up 1 old version");
  });

  it("installs a specific --version using the parameterized download URL", async () => {
    fsState.existing.add(stagedPath("1.0.9", "MuggleAI.exe"));
    stubFetchSequence([
      downloadResponse(),
      checksumsResponse(),
    ]);
    await upgradeCommand({ version: "1.0.9" });
    expect(mcpsMocks.buildElectronAppReleaseAssetUrl).toHaveBeenCalledWith({
      version: "1.0.9",
      assetFileName: "MuggleAI-win32-x64.zip",
    });
    expect(fsState.written.has(join("/data/electron-app/1.0.9", ".install-metadata.json"))).toBe(true);
  });

  it("refuses a --version at or above the signed-from version when its signature does not verify", async () => {
    fsState.existing.add(stagedPath("3.1.4", "MuggleAI.exe"));
    stubFetchSequence([
      downloadResponse(),
      checksumsResponse(),
      { ok: false, status: 404, statusText: "Not Found" },
    ]);
    await upgradeCommand({ version: "3.1.4" });
    expect(childProcessMock.execFile).not.toHaveBeenCalled();
    expect(fsState.written.has(join("/data/electron-app/3.1.4", ".install-metadata.json"))).toBe(false);
  });

  it("verifies a checksum parsed from checksums.txt", async () => {
    fsState.existing.add(EXE_106);
    mcpsMocks.verifyFileChecksum.mockResolvedValue({ valid: true, expected: "e", actual: "e" });
    const sum = "a".repeat(64);
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      { ok: true, status: 200, statusText: "OK", text: async () => `${sum}  MuggleAI-win32-x64.zip\n` },
    ]);
    await upgradeCommand({});
    expect(mcpsMocks.verifyFileChecksum).toHaveBeenCalledWith(expect.any(String), sum);
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Checksum verified");
  });

  it("aborts the install when checksum verification fails", async () => {
    fsState.existing.add(EXE_106);
    mcpsMocks.verifyFileChecksum.mockResolvedValue({ valid: false, expected: "a", actual: "b" });
    const sum = "a".repeat(64);
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      { ok: true, status: 200, statusText: "OK", text: async () => `${sum}  MuggleAI-win32-x64.zip\n` },
    ]);
    await upgradeCommand({});
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Upgrade failed");
  });

  it("exits 1 when the GitHub releases API errors", async () => {
    stubFetchSequence([{ ok: false, status: 500, statusText: "Server Error" }]);
    await upgradeCommand({ check: true });
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("exits 1 when extraction yields no executable", async () => {
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      checksumsResponse(),
    ]);
    await upgradeCommand({});
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("re-downloads the current version when --force is set despite no update", async () => {
    fsState.existing.add(stagedPath("1.0.5", "MuggleAI.exe"));
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.5"]),
      downloadResponse(),
      checksumsResponse(),
    ]);
    await upgradeCommand({ force: true });
    expect(streamMock.pipeline).toHaveBeenCalledOnce();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("treats releases with no electron-app tag as up-to-date", async () => {
    stubFetchSequence([releasesResponse(["not-a-version"])]);
    await upgradeCommand({ check: true });
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("latest version");
  });

  it("skips draft entries when scanning releases", async () => {
    stubFetchSequence([laneReleasesResponse([
      { tag_name: "electron-app-v8.8.8", prerelease: false, draft: true },
      { tag_name: "electron-app-v1.0.7", prerelease: false, draft: false },
    ])]);
    await upgradeCommand({ check: true });
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Latest version:  1.0.7");
  });

  it("requests a full page of releases so sparse staging releases are not cut off", async () => {
    stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
    await upgradeCommand({ check: true });
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    expect(String(fetchMock.mock.calls[0][0])).toContain("per_page=100");
  });

  it("on the stable lane picks the newest stable release and ignores staging ones", async () => {
    stubFetchSequence([laneReleasesResponse([
      { tag_name: "electron-app-staging-v1.0.9", prerelease: true, draft: false },
      { tag_name: "electron-app-v1.0.7", prerelease: false, draft: false },
    ])]);
    await upgradeCommand({ check: true });
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Latest version:  1.0.7");
  });

  it("on the staging lane picks the newest staging release even though GitHub marks it prerelease", async () => {
    mcpsMocks.getElectronAppReleaseTagPrefix.mockReturnValue("electron-app-staging-v");
    stubFetchSequence([laneReleasesResponse([
      { tag_name: "electron-app-v1.0.9", prerelease: false, draft: false },
      { tag_name: "electron-app-staging-v1.0.7", prerelease: true, draft: false },
    ])]);
    await upgradeCommand({ check: true });
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Latest version:  1.0.7");
    expect(mcpsMocks.buildElectronAppReleaseAssetUrl).toHaveBeenCalledWith({
      version: "1.0.7",
      assetFileName: "MuggleAI-win32-x64.zip",
    });
  });

  it("on the staging lane reports up-to-date instead of downloading when only stable releases exist", async () => {
    mcpsMocks.getElectronAppReleaseTagPrefix.mockReturnValue("electron-app-staging-v");
    stubFetchSequence([releasesResponse(["electron-app-v1.11.0"])]);
    await upgradeCommand({});
    expect(logSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("already on the latest");
    expect(streamMock.pipeline).not.toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("refuses to install when the checksums file is absent and the release predates signing", async () => {
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      { ok: false, status: 404, statusText: "Not Found" },
    ]);
    await upgradeCommand({});
    expect(childProcessMock.execFile).not.toHaveBeenCalled();
  });

  it("exits 1 when the download response is not ok", async () => {
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      { ok: false, status: 502, statusText: "Bad Gateway" },
    ]);
    await upgradeCommand({});
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errSpy.mock.calls.map((c) => String(c[0])).join("\n")).toContain("Upgrade failed");
  });

  it("uses the unzip extractor and darwin executable path on macOS", async () => {
    osMock.platform.mockReturnValue("darwin");
    const darwinExe = stagedPath("1.0.6", "MuggleAI.app", "Contents", "MacOS", "MuggleAI");
    fsState.existing.add(darwinExe);
    procArch.value = "arm64";
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      checksumsResponse(),
    ]);
    await upgradeCommand({});
    expect(childProcessMock.execFile.mock.calls[0][0]).toBe("unzip");
    expect(childProcessMock.execFile.mock.calls[0][2]).toEqual(expect.objectContaining({ windowsHide: true }));
  });

  it("finds the Linux executable under its electron-builder name", async () => {
    osMock.platform.mockReturnValue("linux");
    fsState.existing.add(stagedPath("1.0.6", "muggle-ai-studio"));
    stubFetchSequence([
      releasesResponse(["electron-app-v1.0.6"]),
      downloadResponse(),
      checksumsResponse(),
    ]);
    await upgradeCommand({});
    expect(fsState.written.has(join("/data/electron-app/1.0.6", ".install-metadata.json"))).toBe(true);
  });

  describe("choosing the newest installable release", () => {
    const WIN32_ZIP = "MuggleAI-win32-x64.zip";
    const printed = (): string => logSpy.mock.calls.map((callArguments: unknown[]) => String(callArguments[0])).join("\n");

    it("picks the highest version when GitHub lists releases out of version order", async () => {
      stubFetchSequence([releasesResponse([
        "electron-app-v1.24.9",
        "electron-app-v1.24.8",
        "electron-app-v1.24.7",
        "electron-app-v1.24.10",
        "electron-app-v1.24.6",
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.10");
      expect(mcpsMocks.buildElectronAppReleaseAssetUrl).toHaveBeenCalledWith({
        version: "1.24.10",
        assetFileName: WIN32_ZIP,
      });
    });

    it("compares versions numerically, so 1.24.10 beats both 1.24.9 and 1.9.0", async () => {
      stubFetchSequence([releasesResponse(["electron-app-v1.24.9", "electron-app-v1.9.0", "electron-app-v1.24.10"])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.10");
    });

    it("ignores drafts and the other lane even when they carry higher versions", async () => {
      stubFetchSequence([releasesPageResponse([
        releaseFixture("electron-app-v1.30.0", { draft: true }),
        releaseFixture("electron-app-staging-v1.29.0"),
        releaseFixture("electron-app-v1.24.9"),
        releaseFixture("electron-app-v1.24.10"),
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.10");
    });

    it("on the staging lane ignores production releases and staging drafts", async () => {
      mcpsMocks.getElectronAppReleaseTagPrefix.mockReturnValue("electron-app-staging-v");
      stubFetchSequence([releasesPageResponse([
        releaseFixture("electron-app-v1.30.0"),
        releaseFixture("electron-app-staging-v1.24.9"),
        releaseFixture("electron-app-staging-v1.31.0", { draft: true }),
        releaseFixture("electron-app-staging-v1.24.10"),
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.10");
    });

    it.each([
      ["this platform's zip", WIN32_ZIP],
      ["checksums.txt", "checksums.txt"],
      ["the zip's signature bundle", `${WIN32_ZIP}.sigstore.json`],
    ])("skips a newer release that is missing %s", async (_assetDescription, missingAssetName) => {
      stubFetchSequence([releasesPageResponse([
        releaseWithout("electron-app-v1.24.10", [missingAssetName]),
        releaseFixture("electron-app-v1.24.9"),
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.9");
    });

    it("skips a newer release whose zip is still uploading", async () => {
      stubFetchSequence([releasesPageResponse([
        releaseFixture("electron-app-v1.24.10", { openAssetNames: [WIN32_ZIP] }),
        releaseFixture("electron-app-v1.24.9"),
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.9");
    });

    it("judges a release by this platform's assets, not another platform's", async () => {
      osMock.platform.mockReturnValue("darwin");
      procArch.value = "arm64";
      stubFetchSequence([releasesPageResponse([
        releaseWithout("electron-app-v1.24.10", ["MuggleAI-darwin-arm64.zip", "MuggleAI-darwin-arm64.zip.sigstore.json"]),
        releaseFixture("electron-app-v1.24.9"),
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.9");
    });

    it("asks no signature bundle of a release older than the signed-from version", async () => {
      stubFetchSequence([releasesPageResponse([
        releaseFixture("electron-app-v1.0.9", { assetNames: [...STUDIO_ZIP_NAMES, "checksums.txt"] }),
      ])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.0.9");
    });

    it("reads every page of the release list", async () => {
      const secondPageUrl = "https://api.github.com/repositories/1/releases?per_page=100&page=2";
      stubFetchSequence([
        releasesPageResponse([releaseFixture("electron-app-v1.24.9")], secondPageUrl),
        releasesPageResponse([releaseFixture("electron-app-v1.24.10")]),
      ]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.24.10");
      const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
      expect(String(fetchMock.mock.calls[1][0])).toBe(secondPageUrl);
    });

    it("reports up to date when no release on the lane is installable", async () => {
      stubFetchSequence([releasesPageResponse([releaseWithout("electron-app-v1.24.10", [WIN32_ZIP])])]);
      await upgradeCommand({ check: true });
      expect(printed()).toContain("Latest version:  1.0.5");
      expect(printed()).toContain("You are on the latest version.");
    });

    it("installs the version it picked, not the first one listed", async () => {
      fsState.existing.add(stagedPath("1.0.10", "MuggleAI.exe"));
      stubFetchSequence([
        releasesResponse(["electron-app-v1.0.7", "electron-app-v1.0.10", "electron-app-v1.0.9"]),
        downloadResponse(),
        checksumsResponse(),
      ]);
      await upgradeCommand({});
      const overridePath = join("/data", "electron-app-version-override.json");
      expect(JSON.parse(fsState.written.get(overridePath) ?? "{}").version).toBe("1.0.10");
      expect(fsState.written.has(join("/data/electron-app/1.0.10", ".install-metadata.json"))).toBe(true);
    });
  });

  describe("updating the package itself", () => {
    const INSTALLED_VERSION = "5.39.0-staging.361";
    const NEWEST_VERSION = "5.39.0-staging.369";
    const printedLines = (): string => logSpy.mock.calls.map((callArguments) => String(callArguments[0])).join("\n");
    const npmCalls = (): string[][] => npmMock.runNpmCommand.mock.calls.map(([npmArguments]) => npmArguments);
    const globalListing = (version: string): { exitCode: number; stdout: string; stderr: string } => ({
      exitCode: 0,
      stdout: JSON.stringify({ dependencies: { "@muggleai/works": { version: version } } }),
      stderr: "",
    });

    /** npm with a global install behind its staging lane; `installExitCode` is how `npm install -g` ends. */
    function stubNpmBehindItsLane(installExitCode: number): void {
      let isInstalled = false;
      npmMock.runNpmCommand.mockImplementation(async (npmArguments: string[]) => {
        if (npmArguments[0] === "ls") return globalListing(isInstalled ? NEWEST_VERSION : INSTALLED_VERSION);
        if (npmArguments[0] === "view") return { exitCode: 0, stdout: `${NEWEST_VERSION}\n`, stderr: "" };
        isInstalled = installExitCode === 0;
        return { exitCode: installExitCode, stdout: "", stderr: installExitCode === 0 ? "" : "npm error code EPERM" };
      });
    }

    it("updates the global package on its lane after the Electron app and reports both versions", async () => {
      stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
      stubNpmBehindItsLane(0);

      await upgradeCommand({});

      expect(npmCalls()).toContainEqual(["install", "-g", "@muggleai/works@staging"]);
      expect(printedLines()).toContain(`@muggleai/works updated: ${INSTALLED_VERSION} → ${NEWEST_VERSION}`);
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it("--check reports the newer package without installing it", async () => {
      stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
      stubNpmBehindItsLane(0);

      await upgradeCommand({ check: true });

      expect(printedLines()).toContain(`${INSTALLED_VERSION} → ${NEWEST_VERSION}`);
      expect(npmCalls().some((npmArguments) => npmArguments[0] === "install")).toBe(false);
    });

    it("leaves the package alone when a specific Electron --version is asked for", async () => {
      fsState.existing.add(stagedPath("1.0.9", "MuggleAI.exe"));
      stubFetchSequence([downloadResponse(), checksumsResponse()]);
      stubNpmBehindItsLane(0);

      await upgradeCommand({ version: "1.0.9" });

      expect(npmMock.runNpmCommand).not.toHaveBeenCalled();
    });

    it("exits 1 with npm's error when the package cannot be installed", async () => {
      stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
      stubNpmBehindItsLane(1);

      await upgradeCommand({});

      expect(String(errSpy.mock.calls[0][0])).toContain("npm error code EPERM");
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it("leaves the package alone when the Electron upgrade fails", async () => {
      stubFetchSequence([{ ok: false, status: 500, statusText: "Server Error", headers: { get: () => null } }]);
      stubNpmBehindItsLane(0);

      await upgradeCommand({});

      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(npmMock.runNpmCommand).not.toHaveBeenCalled();
    });

    it("refreshes iOS testing only once the package is installed", async () => {
      stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);
      stubNpmBehindItsLane(0);
      iosRefreshMock.refreshIosSetupAfterUpgrade.mockClear();

      await upgradeCommand({ check: true });
      await upgradeCommand({ version: "1.0.6" });
      expect(iosRefreshMock.refreshIosSetupAfterUpgrade).not.toHaveBeenCalled();

      await upgradeCommand({});
      expect(iosRefreshMock.refreshIosSetupAfterUpgrade).toHaveBeenCalledWith("/data");
      expect(iosRefreshMock.refreshIosSetupAfterUpgrade.mock.invocationCallOrder[0]).toBeGreaterThan(
        npmMock.runNpmCommand.mock.invocationCallOrder.at(-1)!,
      );
    });

    it("says so and succeeds when npm has no global install", async () => {
      stubFetchSequence([releasesResponse(["electron-app-v1.0.5"])]);

      await upgradeCommand({});

      expect(printedLines()).toContain("has no npm global install");
      expect(exitSpy).not.toHaveBeenCalled();
    });
  });
});
