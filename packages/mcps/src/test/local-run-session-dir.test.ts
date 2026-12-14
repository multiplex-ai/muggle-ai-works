/**
 * A local run executes beside others only when its Studio lists the run-session-dir capability: it
 * then takes a pooled slot and browses in a session folder of its own, removed once it exits. A
 * Studio without the capability runs alone, sharing its session as before.
 */
import { EventEmitter } from "node:events";
import * as fs from "fs/promises";
import * as os from "node:os";
import * as path from "path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  dataDir: "",
  electronAppPath: null as string | null,
  spawnedEnvs: [] as Array<Record<string, string | undefined>>,
  spawnedChildren: [] as unknown[],
  lockRequests: [] as Array<Record<string, unknown>>,
}));

const createRunResult = vi.hoisted(() => vi.fn((_params: Record<string, unknown>) => ({ id: "44444444-4444-4444-8444-444444444444" })));
const updateRunResult = vi.hoisted(() => vi.fn((_runId: string, _update: Record<string, unknown>) => undefined));

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({ logLevel: "silent", localQa: { dataDir: harness.dataDir } }),
  getElectronAppDir: () => "/fake/electron",
  getElectronAppVersion: () => "0.0.0",
  resolveElectronAppPathOrNull: () => harness.electronAppPath,
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

// The service reads its own package.json for version metadata; point it at a stub in the test's data dir.
vi.mock("node:url", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:url")>();
  return {
    ...actual,
    fileURLToPath: (url: string | URL) =>
      String(url).includes("execution-service")
        ? path.join(harness.dataDir, "pkg", "dist", "mcp", "execution-service.js")
        : actual.fileURLToPath(url),
  };
});

vi.mock("../shared/llm-env-service.js", () => ({
  applyLlmEnvOverrides: (env: NodeJS.ProcessEnv) => ({ env: env, appliedNames: [] }),
}));

vi.mock("../mcp/local/services/local-execution-lock.js", () => ({
  acquireLocalExecutionLock: async (lockRequest: Record<string, unknown>) => {
    harness.lockRequests.push(lockRequest);
    return { release: async () => undefined };
  },
}));

vi.mock("../shared/data-dir.js", () => ({
  getDataDir: () => harness.dataDir,
}));

vi.mock("../mcp/local/services/index.js", () => ({
  getAuthService: () => ({
    getRenewedAuthStatus: async () => ({ authenticated: true, userId: "user-1" }),
    loadStoredAuth: () => ({ accessToken: "token", email: "user@example.com", userId: "user-1" }),
  }),
  getRunResultStorageService: () => ({
    createRunResult: createRunResult,
    createTestScript: () => ({ id: "local-ts-1" }),
    updateRunResult: updateRunResult,
    updateTestScript: vi.fn(),
  }),
  getStorageService: () => ({ getSessionsDir: () => path.join(harness.dataDir, "sessions") }),
}));

class FakeStudioProcess extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = vi.fn(() => true);

  exit(code: number): void {
    this.emit("close", code, null);
  }
}

vi.mock("child_process", () => ({
  spawn: (_command: string, _spawnArgs: string[], spawnOptions: { env: Record<string, string | undefined> }) => {
    const child = new FakeStudioProcess();
    harness.spawnedEnvs.push(spawnOptions.env);
    harness.spawnedChildren.push(child);
    return child;
  },
}));

import { executeReplay } from "../mcp/local/services/execution-service.js";
import {
  readStudioCapabilitiesAsync,
  removeAbandonedStudioRunSessionDirsAsync,
} from "../mcp/local/services/studio-run-session.js";
import { StudioCapabilityEnum } from "../mcp/local/services/studio-run-session-types.js";

const RUN_ID = "44444444-4444-4444-8444-444444444444";

const startReplay = () =>
  executeReplay({
    testScript: {
      id: "ts-1",
      name: "Checkout",
      testCaseId: "tc-1",
      projectId: "proj-1",
      useCaseId: "uc-1",
      url: "https://app.example.com",
      actionScriptId: "as-1",
    } as never,
    actionScript: [],
    testCaseDescription: "Check out as the seeded buyer",
    localUrl: "http://localhost:3000",
    cwd: "/repo",
    timeoutMs: 60_000,
  });

const studioResourcesDir = (): string =>
  path.join(harness.dataDir, "studio", os.platform() === "darwin" ? path.join("..", "Resources") : "resources");

const writeStudioCapabilities = async (capabilitiesFile: unknown): Promise<void> => {
  await fs.writeFile(path.join(studioResourcesDir(), "studio-capabilities.json"), JSON.stringify(capabilitiesFile));
};

const runSessionDir = (): string => path.join(harness.dataDir, "run-sessions", RUN_ID);

const finishStudioRunAsync = async (runPromise: Promise<unknown>): Promise<void> => {
  await vi.waitFor(() => expect(harness.spawnedChildren).toHaveLength(1));
  (harness.spawnedChildren[0] as FakeStudioProcess).exit(1);
  await runPromise;
};

beforeEach(async () => {
  harness.dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "muggle-run-session-dir-"));
  await fs.mkdir(path.join(harness.dataDir, "pkg"), { recursive: true });
  await fs.writeFile(
    path.join(harness.dataDir, "pkg", "package.json"),
    JSON.stringify({ name: "@muggleai/works", version: "0.0.0", muggleConfig: { electronAppVersion: "0.0.0" } }),
  );
  await fs.mkdir(studioResourcesDir(), { recursive: true });
  harness.electronAppPath = path.join(harness.dataDir, "studio", "MuggleAI.exe");
  harness.spawnedEnvs = [];
  harness.spawnedChildren = [];
  harness.lockRequests = [];
  createRunResult.mockClear();
  updateRunResult.mockClear();
});

afterEach(async () => {
  await fs.rm(harness.dataDir, { recursive: true, force: true });
});

describe("a local run on a Studio that gives each run its own session folder", () => {
  it("takes a pooled slot, names its folder to Studio, and removes the folder once Studio exits", async () => {
    await writeStudioCapabilities({ capabilities: [StudioCapabilityEnum.RunSessionDir] });

    const run = startReplay();
    await vi.waitFor(() => expect(harness.spawnedEnvs).toHaveLength(1));
    await fs.mkdir(path.join(runSessionDir(), "Partitions"), { recursive: true });
    await finishStudioRunAsync(run);

    expect(harness.lockRequests[0]).toMatchObject({ cwd: "/repo", isExclusive: false });
    expect(harness.spawnedEnvs[0].MUGGLE_STUDIO_RUN_SESSION_DIR).toBe(runSessionDir());
    await vi.waitFor(async () => expect(await fs.stat(runSessionDir()).catch(() => null)).toBeNull());
  });
});

describe("a local run on a Studio that predates its own session folder", () => {
  it.each([
    { studioKind: "no capabilities file", capabilitiesFile: undefined },
    { studioKind: "only capabilities this server does not know", capabilitiesFile: { capabilities: ["teleport"] } },
    { studioKind: "an unreadable capabilities file", capabilitiesFile: "not json" },
  ])("runs alone with $studioKind, sharing its session as before", async ({ capabilitiesFile }) => {
    if (capabilitiesFile !== undefined) await writeStudioCapabilities(capabilitiesFile);

    await finishStudioRunAsync(startReplay());

    expect(harness.lockRequests[0]).toMatchObject({ isExclusive: true });
    expect(harness.spawnedEnvs[0]).not.toHaveProperty("MUGGLE_STUDIO_RUN_SESSION_DIR");
  });

  it("runs alone when no Studio is installed", async () => {
    harness.electronAppPath = null;

    await startReplay();

    expect(harness.lockRequests[0]).toMatchObject({ isExclusive: true });
    expect(harness.spawnedEnvs).toEqual([]);
  });
});

describe("readStudioCapabilitiesAsync", () => {
  it("keeps only the capabilities this server knows", async () => {
    await writeStudioCapabilities({ capabilities: ["teleport", StudioCapabilityEnum.RunSessionDir] });

    const capabilities = await readStudioCapabilitiesAsync({
      executablePath: harness.electronAppPath as string,
      platformName: os.platform(),
    });

    expect(capabilities).toEqual([StudioCapabilityEnum.RunSessionDir]);
  });
});

describe("removeAbandonedStudioRunSessionDirsAsync", () => {
  it("removes only folders untouched for longer than any run lasts", async () => {
    const runSessionsDir = path.join(harness.dataDir, "run-sessions");
    await fs.mkdir(path.join(runSessionsDir, "abandoned-run"), { recursive: true });
    await fs.mkdir(path.join(runSessionsDir, "running-run"), { recursive: true });
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await fs.utimes(path.join(runSessionsDir, "abandoned-run"), twoDaysAgo, twoDaysAgo);

    await removeAbandonedStudioRunSessionDirsAsync();

    expect((await fs.readdir(runSessionsDir)).sort()).toEqual(["running-run"]);
  });
});
