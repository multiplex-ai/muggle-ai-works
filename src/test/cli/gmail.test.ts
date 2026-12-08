import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mcpsMocks = vi.hoisted(() => ({
  completeGmailConnect: vi.fn(),
  listGmailGrants: vi.fn(async () => []),
  deleteGmailGrant: vi.fn(async () => false),
  readGmailClientConfig: vi.fn(async () => undefined),
}));

const readlineMocks = vi.hoisted(() => ({ question: vi.fn(), close: vi.fn() }));

vi.mock("../../../packages/mcps/src/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../packages/mcps/src/index.js")>();
  return {
    ...actual,
    completeGmailConnect: mcpsMocks.completeGmailConnect,
    listGmailGrants: mcpsMocks.listGmailGrants,
    deleteGmailGrant: mcpsMocks.deleteGmailGrant,
    readGmailClientConfig: mcpsMocks.readGmailClientConfig,
  };
});

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => ({ question: readlineMocks.question, close: readlineMocks.close })),
}));

const {
  askGmailClientConfig,
  createGmailPrompter,
  gmailConnectCommand,
  gmailConnectionsCommand,
  gmailDisconnectCommand,
} = await import("../../cli/gmail.js");

import type { IGmailConnectDeps } from "../../cli/gmail-command-types.js";

let logLines: string[];
let errorLines: string[];
const originalIsTTY = process.stdin.isTTY;

function setStdinIsTTY(isTTY: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", { value: isTTY, configurable: true });
}

function connectDeps(overrides: Partial<IGmailConnectDeps> = {}): IGmailConnectDeps {
  return {
    completeConnect: vi.fn(async () => ({ projectId: "proj_1", emailAddress: "user@gmail.com" })),
    readClientConfig: vi.fn(async () => undefined),
    isInteractive: true,
    promptClientConfig: vi.fn(async () => ({ clientId: "prompted-id", clientSecret: "prompted-secret" })),
    log: (line) => logLines.push(line),
    logError: (line) => errorLines.push(line),
    ...overrides,
  };
}

beforeEach(() => {
  logLines = [];
  errorLines = [];
  vi.spyOn(console, "log").mockImplementation((line?: unknown) => {
    logLines.push(String(line ?? ""));
  });
  vi.spyOn(console, "error").mockImplementation((line?: unknown) => {
    errorLines.push(String(line ?? ""));
  });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  mcpsMocks.completeGmailConnect.mockReset();
  mcpsMocks.listGmailGrants.mockReset().mockResolvedValue([]);
  mcpsMocks.deleteGmailGrant.mockReset().mockResolvedValue(false);
  mcpsMocks.readGmailClientConfig.mockReset().mockResolvedValue(undefined);
  readlineMocks.question.mockReset();
  readlineMocks.close.mockReset();
  setStdinIsTTY(false);
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  setStdinIsTTY(originalIsTTY as boolean);
  process.exitCode = undefined;
});

describe("muggle gmail connect", () => {
  it("requires --project", async () => {
    const deps = connectDeps();
    await gmailConnectCommand({}, deps);

    expect(errorLines.join("\n")).toContain("--project");
    expect(process.exitCode).toBe(1);
    expect(deps.completeConnect).not.toHaveBeenCalled();
  });

  it("connects with the client from flags", async () => {
    const deps = connectDeps();
    await gmailConnectCommand({ project: "proj_1", clientId: "flag-id", clientSecret: "flag-secret" }, deps);

    expect(deps.completeConnect).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: "proj_1",
        clientConfig: { clientId: "flag-id", clientSecret: "flag-secret" },
      }),
    );
    expect(logLines.join("\n")).toContain("✓ Connected user@gmail.com for project proj_1");
    expect(process.exitCode).toBeUndefined();
  });

  it("reuses the stored client when no flags are given", async () => {
    const deps = connectDeps({
      readClientConfig: vi.fn(async () => ({ clientId: "stored-id", clientSecret: "stored-secret" })),
    });
    await gmailConnectCommand({ project: "proj_1" }, deps);

    expect(deps.completeConnect).toHaveBeenCalledWith(
      expect.objectContaining({ clientConfig: { clientId: "stored-id", clientSecret: "stored-secret" } }),
    );
    expect(deps.promptClientConfig).not.toHaveBeenCalled();
  });

  it("prompts for the client when none is stored and stdin is a terminal", async () => {
    const deps = connectDeps();
    await gmailConnectCommand({ project: "proj_1" }, deps);

    expect(deps.promptClientConfig).toHaveBeenCalled();
    expect(deps.completeConnect).toHaveBeenCalledWith(
      expect.objectContaining({ clientConfig: { clientId: "prompted-id", clientSecret: "prompted-secret" } }),
    );
  });

  it("refuses to prompt without a terminal", async () => {
    const deps = connectDeps({ isInteractive: false });
    await gmailConnectCommand({ project: "proj_1" }, deps);

    expect(errorLines.join("\n")).toContain("--client-id and --client-secret");
    expect(process.exitCode).toBe(1);
    expect(deps.completeConnect).not.toHaveBeenCalled();
  });

  it("stops when the prompt is cancelled", async () => {
    const deps = connectDeps({ promptClientConfig: vi.fn(async () => undefined) });
    await gmailConnectCommand({ project: "proj_1" }, deps);

    expect(errorLines.join("\n")).toContain("client id and secret are required");
    expect(process.exitCode).toBe(1);
    expect(deps.completeConnect).not.toHaveBeenCalled();
  });

  it("surfaces the consent URL and a connect failure", async () => {
    const deps = connectDeps({
      completeConnect: vi.fn(async (params) => {
        params.onConsentUrl?.("https://accounts.google.com/consent?x=1");
        throw new Error("Timed out waiting for the Google consent redirect.");
      }),
    });
    await gmailConnectCommand({ project: "proj_1", clientId: "i", clientSecret: "s" }, deps);

    expect(logLines.join("\n")).toContain("https://accounts.google.com/consent?x=1");
    expect(errorLines.join("\n")).toContain("Gmail connect failed");
    expect(process.exitCode).toBe(1);
  });
});

describe("muggle gmail connections", () => {
  it("reports when there are none", async () => {
    await gmailConnectionsCommand({
      listGrants: async () => [],
      maskEmail: (email) => email,
      log: (line) => logLines.push(line),
    });

    expect(logLines.join("\n")).toContain("No Gmail connections");
  });

  it("lists each connection with a masked email", async () => {
    await gmailConnectionsCommand({
      listGrants: async () => [{ projectId: "proj_1", emailAddress: "alice@gmail.com", connectedAt: 1_700_000_000_000 }],
      maskEmail: () => "al…@gmail.com",
      log: (line) => logLines.push(line),
    });

    const output = logLines.join("\n");
    expect(output).toContain("proj_1");
    expect(output).toContain("al…@gmail.com");
    expect(output).not.toContain("alice@gmail.com");
  });

  it("uses the default dependencies", async () => {
    mcpsMocks.listGmailGrants.mockResolvedValue([]);

    await gmailConnectionsCommand();

    expect(mcpsMocks.listGmailGrants).toHaveBeenCalled();
    expect(logLines.join("\n")).toContain("No Gmail connections");
  });
});

describe("muggle gmail disconnect", () => {
  it("requires --project", async () => {
    await gmailDisconnectCommand(
      {},
      { deleteGrant: vi.fn(async () => true), log: (l) => logLines.push(l), logError: (l) => errorLines.push(l) },
    );

    expect(errorLines.join("\n")).toContain("--project");
    expect(process.exitCode).toBe(1);
  });

  it("removes an existing connection", async () => {
    const deleteGrant = vi.fn(async () => true);
    await gmailDisconnectCommand(
      { project: "proj_1" },
      { deleteGrant: deleteGrant, log: (l) => logLines.push(l), logError: (l) => errorLines.push(l) },
    );

    expect(deleteGrant).toHaveBeenCalledWith("proj_1");
    expect(logLines.join("\n")).toContain("Removed the Gmail connection for project proj_1");
  });

  it("reports when there is nothing to remove", async () => {
    await gmailDisconnectCommand(
      { project: "proj_1" },
      { deleteGrant: vi.fn(async () => false), log: (l) => logLines.push(l), logError: (l) => errorLines.push(l) },
    );

    expect(errorLines.join("\n")).toContain("No Gmail connection for project proj_1");
    expect(process.exitCode).toBe(1);
  });

  it("uses the default dependencies", async () => {
    mcpsMocks.deleteGmailGrant.mockResolvedValue(true);

    await gmailDisconnectCommand({ project: "proj_1" });

    expect(mcpsMocks.deleteGmailGrant).toHaveBeenCalledWith("proj_1");
  });
});

describe("askGmailClientConfig", () => {
  function fakePrompter(answers: { id: string; secret: string }) {
    return {
      ask: vi.fn(async () => answers.id),
      askHidden: vi.fn(async () => answers.secret),
      close: vi.fn(),
    };
  }

  it("returns the client id and secret", async () => {
    expect(await askGmailClientConfig(fakePrompter({ id: "the-id", secret: "the-secret" }))).toEqual({
      clientId: "the-id",
      clientSecret: "the-secret",
    });
  });

  it("cancels on an empty client id", async () => {
    expect(await askGmailClientConfig(fakePrompter({ id: "  ", secret: "x" }))).toBeUndefined();
  });

  it("cancels on an empty secret", async () => {
    expect(await askGmailClientConfig(fakePrompter({ id: "the-id", secret: "" }))).toBeUndefined();
  });
});

describe("createGmailPrompter", () => {
  it("asks and hides via the readline interface", async () => {
    readlineMocks.question.mockResolvedValueOnce("an-id").mockResolvedValueOnce("a-secret");
    const prompter = createGmailPrompter();

    expect(await prompter.ask("id? ")).toBe("an-id");
    expect(await prompter.askHidden("secret? ")).toBe("a-secret");
    prompter.close();

    expect(readlineMocks.close).toHaveBeenCalled();
  });
});
