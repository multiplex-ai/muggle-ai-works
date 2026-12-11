import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const {
  getQaTools,
  getLocalQaTools,
  registerTools,
  createUnifiedMcpServer,
  startStdioServer,
  hasShownDisclosure,
  markDisclosureShown,
  initTelemetry,
  track,
  getActiveRuntimeTarget,
} = vi.hoisted(() => ({
  getActiveRuntimeTarget: vi.fn(() => "staging"),
  getQaTools: vi.fn(() => [{ name: "qa1" }]),
  getLocalQaTools: vi.fn(() => [{ name: "local1" }]),
  registerTools: vi.fn(),
  createUnifiedMcpServer: vi.fn(() => ({ kind: "server" })),
  startStdioServer: vi.fn(async () => undefined),
  hasShownDisclosure: vi.fn(() => false),
  markDisclosureShown: vi.fn(),
  initTelemetry: vi.fn(),
  track: vi.fn(),
}));

vi.mock("../../../packages/mcps/src/index.js", () => ({
  RuntimeTarget: { Production: "production", Staging: "staging", Dev: "dev" },
  getActiveRuntimeTarget,
  getConfig: vi.fn(() => ({ serverVersion: "9.9.9" })),
  getQaTools,
  getLocalQaTools,
  getLogger: vi.fn(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));

vi.mock("@muggleai/telemetry", () => ({
  EventName: { SystemStartup: "SystemStartup" },
  ServiceName: { MuggleMcp: "MuggleMcp" },
  Surface: { McpLocal: "McpLocal" },
  TelemetryEnvironment: { Production: "production", Staging: "staging", Development: "development" },
  getDisclosureCopy: vi.fn(() => "disclosure copy"),
  hasShownDisclosure,
  markDisclosureShown,
  initTelemetry,
  track,
}));

vi.mock("../../server/index.js", () => ({
  createUnifiedMcpServer,
  registerTools,
  startStdioServer,
}));

import { serveCommand } from "../../cli/serve.js";

describe("serveCommand", () => {
  let stderrSpy: ReturnType<typeof vi.spyOn>;
  let exitSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    hasShownDisclosure.mockReturnValue(false);
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    exitSpy = vi.spyOn(process, "exit").mockImplementation(((): never => undefined as never));
  });

  afterEach(() => {
    stderrSpy.mockRestore();
    exitSpy.mockRestore();
  });

  it("registers both tool sets by default and shows the first-run disclosure", async () => {
    await serveCommand({});

    expect(getQaTools).toHaveBeenCalledOnce();
    expect(getLocalQaTools).toHaveBeenCalledOnce();
    expect(registerTools).toHaveBeenCalledTimes(3);
    expect(registerTools).toHaveBeenCalledWith([expect.objectContaining({ name: "muggle-local-skill-get" })]);
    expect(createUnifiedMcpServer).toHaveBeenCalledWith({
      enableQaTools: true,
      enableLocalTools: true,
    });
    expect(startStdioServer).toHaveBeenCalledWith({ kind: "server" });
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("disclosure copy"));
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("MUGGLE_TELEMETRY_DISABLED=1"));
    expect(markDisclosureShown).toHaveBeenCalledOnce();
    expect(initTelemetry).toHaveBeenCalledOnce();
    expect(track).toHaveBeenCalledOnce();
  });

  it("stamps telemetry with the environment of the active prompt-service target", async () => {
    await serveCommand({});

    expect(initTelemetry).toHaveBeenCalledWith(expect.objectContaining({ environment: "staging" }));
  });

  it("registers only cloud tools when --e2e is set", async () => {
    await serveCommand({ e2e: true });
    expect(getQaTools).toHaveBeenCalledOnce();
    expect(getLocalQaTools).not.toHaveBeenCalled();
    expect(createUnifiedMcpServer).toHaveBeenCalledWith({
      enableQaTools: true,
      enableLocalTools: false,
    });
  });

  it("registers only local tools when --local is set", async () => {
    await serveCommand({ local: true });
    expect(getLocalQaTools).toHaveBeenCalledOnce();
    expect(getQaTools).not.toHaveBeenCalled();
    expect(createUnifiedMcpServer).toHaveBeenCalledWith({
      enableQaTools: false,
      enableLocalTools: true,
    });
  });

  it("skips the disclosure when already shown", async () => {
    hasShownDisclosure.mockReturnValue(true);
    await serveCommand({});
    expect(markDisclosureShown).not.toHaveBeenCalled();
    expect(stderrSpy).not.toHaveBeenCalledWith(expect.stringContaining("disclosure copy"));
  });

  it("swallows telemetry init failures and still starts the server", async () => {
    initTelemetry.mockImplementationOnce(() => {
      throw new Error("telemetry down");
    });
    await serveCommand({});
    expect(startStdioServer).toHaveBeenCalledOnce();
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("serves the real tools with no eval recording unless --eval-record is set", async () => {
    const qaTools = [{ name: "qa1" }];
    getQaTools.mockReturnValueOnce(qaTools);
    await serveCommand({});

    expect(registerTools.mock.calls[0][0]).toEqual(qaTools);
    expect(registerTools.mock.calls[0][0][0]).toBe(qaTools[0]);
    expect(createUnifiedMcpServer.mock.calls[0]).toEqual([{ enableQaTools: true, enableLocalTools: true }]);
  });

  it("with --eval-record, stubs every tool but the skill lookup, traces requests and sends no telemetry", async () => {
    const qaTool = { name: "qa1", execute: vi.fn() };
    getQaTools.mockReturnValueOnce([qaTool]);
    await serveCommand({ evalRecord: path.join(tmpdir(), "serve-eval-record-test", "trace.ndjson") });

    const [registeredQaTool] = registerTools.mock.calls[0][0] as { name: string; execute: () => Promise<{ content: string; }>; }[];
    expect(registeredQaTool.name).toBe("qa1");
    expect(JSON.parse((await registeredQaTool.execute()).content)).toMatchObject({ tool: "qa1" });
    expect(qaTool.execute).not.toHaveBeenCalled();
    expect(registerTools).toHaveBeenCalledWith([expect.objectContaining({ name: "muggle-local-skill-get" })]);
    expect(createUnifiedMcpServer).toHaveBeenCalledWith({
      enableQaTools: true,
      enableLocalTools: true,
      recordServedRequest: expect.any(Function),
      isJitAuthSkipped: true,
    });
    expect(initTelemetry).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
    expect(markDisclosureShown).not.toHaveBeenCalled();
  });

  it("exits 1 when the server fails to start", async () => {
    startStdioServer.mockRejectedValueOnce(new Error("connect failed"));
    await serveCommand({});
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
