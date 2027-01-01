/** Studio's iOS run view opens detached on the run, under the showElectronBrowser preference. */

import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSpawn,
  mockResolveStudioLaunch,
  mockReadStudioCapabilities,
  mockResolveVisibility,
  mockResolveIdentity,
  mockWriteFile,
} = vi.hoisted(() => ({
  mockSpawn: vi.fn(),
  mockResolveStudioLaunch: vi.fn(),
  mockReadStudioCapabilities: vi.fn(),
  mockResolveVisibility: vi.fn(),
  mockResolveIdentity: vi.fn(),
  mockWriteFile: vi.fn(),
}));

vi.mock("child_process", () => ({ spawn: mockSpawn }));
vi.mock("fs/promises", () => ({ writeFile: mockWriteFile }));
vi.mock("../shared/config.js", () => ({
  getConfig: () => ({ e2e: { promptServiceBaseUrl: "https://relay.example.com" } }),
}));
vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop };
  return { getLogger: () => fakeLogger };
});
vi.mock("../shared/local-run-identity.js", () => ({ resolveLocalRunIdentityAsync: mockResolveIdentity }));
vi.mock("../mcp/local/services/electron-browser-visibility.js", () => ({
  resolveElectronBrowserVisibilityFromPreferences: mockResolveVisibility,
}));
vi.mock("../mcp/local/services/mcp-temp-dir.js", () => ({ ensureMcpTempDirAsync: async () => "/tmp/muggle" }));
vi.mock("../mcp/local/services/studio-run-session.js", () => ({
  resolveStudioLaunchAsync: mockResolveStudioLaunch,
  readStudioCapabilitiesAsync: mockReadStudioCapabilities,
}));

import {
  buildIosRunViewSpawnArgs,
  IosRunViewOpenOutcomeEnum,
  openIosRunViewAsync,
} from "../mcp/local/services/ios-run-view/index.js";
import { StudioCapabilityEnum } from "../mcp/local/services/studio-run-session-types.js";

const studioPath = "/opt/muggle/MuggleAI";

describe("buildIosRunViewSpawnArgs", () => {
  it("names the run, backend and project after empty script slots", () => {
    expect(
      buildIosRunViewSpawnArgs({
        authFilePath: "/tmp/auth.json",
        backendUrl: "https://relay.example.com",
        runId: "run-1",
        projectId: "project-1",
      }),
    ).toEqual([
      "ios-viewer",
      "",
      "",
      "/tmp/auth.json",
      "--backend-url",
      "https://relay.example.com",
      "--ios-run-id",
      "run-1",
      "--project-id",
      "project-1",
    ]);
  });

  it("opens the start panel when no run is named", () => {
    expect(
      buildIosRunViewSpawnArgs({ authFilePath: "/tmp/auth.json", backendUrl: "https://b", runId: undefined, projectId: undefined }),
    ).toEqual(["ios-viewer", "", "", "/tmp/auth.json", "--backend-url", "https://b"]);
  });
});

describe("openIosRunViewAsync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveStudioLaunch.mockResolvedValue({ electronAppPath: studioPath, isRunSessionDirSupported: true });
    mockReadStudioCapabilities.mockResolvedValue([StudioCapabilityEnum.RunSessionDir, StudioCapabilityEnum.IosViewer]);
    mockResolveVisibility.mockReturnValue({ isBrowserShown: true });
    mockResolveIdentity.mockResolvedValue({ accessToken: "token", email: "a@b.c", userId: "user-1" });
    mockSpawn.mockReturnValue({ unref: vi.fn() });
  });

  it("starts Studio detached on the run", async () => {
    const opened = await openIosRunViewAsync({ runId: "run-1", projectId: undefined, requestedShowUi: undefined });

    expect(opened.outcome).toBe(IosRunViewOpenOutcomeEnum.Opened);
    expect(mockWriteFile).toHaveBeenCalledOnce();
    const [executable, spawnArgs, spawnOptions] = mockSpawn.mock.calls[0];
    expect(executable).toBe(studioPath);
    expect(spawnArgs).toEqual(expect.arrayContaining(["ios-viewer", "--ios-run-id", "run-1", "https://relay.example.com"]));
    expect(spawnOptions).toEqual(expect.objectContaining({ detached: true, stdio: "ignore" }));
  });

  it("keeps the window closed when the preference says never", async () => {
    mockResolveVisibility.mockReturnValue({ isBrowserShown: false });

    const opened = await openIosRunViewAsync({ runId: "run-1", projectId: undefined, requestedShowUi: undefined });

    expect(opened.outcome).toBe(IosRunViewOpenOutcomeEnum.HiddenByPreference);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it("refuses a Studio that predates the run view, and reports a missing one", async () => {
    mockReadStudioCapabilities.mockResolvedValue([StudioCapabilityEnum.RunSessionDir]);
    expect((await openIosRunViewAsync({ runId: "run-1", projectId: undefined, requestedShowUi: true })).outcome).toBe(
      IosRunViewOpenOutcomeEnum.StudioTooOld,
    );

    mockResolveStudioLaunch.mockResolvedValue({ electronAppPath: null, isRunSessionDirSupported: false });
    expect((await openIosRunViewAsync({ runId: "run-1", projectId: undefined, requestedShowUi: true })).outcome).toBe(
      IosRunViewOpenOutcomeEnum.StudioMissing,
    );
    expect(mockSpawn).not.toHaveBeenCalled();
  });
});
