/**
 * requestSecretEntry end to end against a scripted "user" driving the served page: project and safe destinations,
 * same-name replacement, cancel, timeout, browser-not-opened, unavailable stores, and a sentinel value that must never
 * reach the tool result, logs, telemetry, or the safe's index file.
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { IBrowserOpenOptions, IBrowserOpenResult } from "../shared/open-browser.js";

const harness = vi.hoisted(() => ({
  homeDir: "",
  loggedCalls: [] as unknown[][],
  telemetryEvents: [] as unknown[],
  browserScript: undefined as undefined | ((options: { url: string; displayUrl?: string }) => Promise<{ opened: boolean }>),
  gateway: undefined as unknown,
  keyStoreFactory: undefined as unknown,
}));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => harness.homeDir }));

vi.mock("../shared/logger.js", () => {
  const record =
    (level: string) =>
    (...logArguments: unknown[]) => {
      harness.loggedCalls.push([level, ...logArguments]);
    };
  const recordingLogger = {
    info: record("info"),
    warn: record("warn"),
    error: record("error"),
    debug: record("debug"),
    child: () => recordingLogger,
  };
  return { getLogger: () => recordingLogger, createChildLogger: () => recordingLogger, resetLogger: () => undefined };
});

vi.mock("@muggleai/telemetry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@muggleai/telemetry")>();
  return {
    ...actual,
    track: (telemetryEvent: unknown) => {
      harness.telemetryEvents.push(telemetryEvent);
    },
  };
});

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
}));

vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: vi.fn() }) }));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

vi.mock("../shared/open-browser.js", () => ({
  openBrowserUrl: async (options: { url: string; displayUrl?: string }) =>
    harness.browserScript ? harness.browserScript(options) : { opened: false, error: "no browser" },
}));

vi.mock("../mcp/local/services/secret-entry/project-secret-gateway.js", () => ({
  createProjectSecretGateway: () => harness.gateway,
}));

vi.mock("../mcp/local/services/secret-safe/secret-safe-key-store.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../mcp/local/services/secret-safe/secret-safe-key-store.js")>();
  return {
    ...actual,
    createSecretSafeKeyStore: () => (harness.keyStoreFactory as () => unknown)(),
  };
});

import { GatewayError, McpErrorCode } from "../mcp/e2e/types.js";
import { requestSecretEntry } from "../mcp/local/services/secret-entry/request-secret-entry.js";
import {
  SECRET_ENTRY_PAGE_HEADING,
  SECRET_ENTRY_TOKEN_HEADER,
} from "../mcp/local/services/secret-entry/secret-entry-constants.js";
import {
  SecretEntryDestination,
  SecretEntryFailureReason,
  SecretEntryFieldOutcome,
  SecretEntryFieldSource,
  SecretEntryStatus,
  type IProjectSecretGateway,
  type IProjectSecretWrite,
  type ISecretEntrySubmittedField,
} from "../mcp/local/services/secret-entry/secret-entry-types.js";
import {
  findSecretSafeEntry,
  getSecretSafeIndexPath,
  resolveSecretSafeRef,
  SecretSafeEntryKind,
  SecretSafeKeyStoreBackend,
  SecretSafeUnavailableError,
  type ISecretSafeKeyStore,
} from "../mcp/local/services/secret-safe/index.js";
import { executeTool } from "../mcp/tools/local/tool-registry.js";

const SENTINEL_VALUE = "sentinel-Zq7!value-never-leaks";
const PROJECT_ID = "9a7b0000-0000-4000-8000-000000000001";

interface IPageReply {
  statusCode: number;
  body: string;
}

function postFromPage(entryUrl: string, routePath: string, requestBody: unknown): Promise<IPageReply> {
  const pageUrl = new URL(entryUrl);
  return new Promise((resolve, reject) => {
    const outgoing = http.request(
      {
        host: pageUrl.hostname,
        port: Number(pageUrl.port),
        method: "POST",
        path: routePath,
        agent: false,
        headers: {
          "Content-Type": "application/json",
          Origin: pageUrl.origin,
          [SECRET_ENTRY_TOKEN_HEADER]: pageUrl.hash.slice(1),
        },
      },
      (incoming) => {
        let body = "";
        incoming.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        incoming.on("end", () => resolve({ statusCode: incoming.statusCode ?? 0, body: body }));
      },
    );
    outgoing.on("error", reject);
    outgoing.end(JSON.stringify(requestBody));
  });
}

function getPage(entryUrl: string): Promise<string> {
  const pageUrl = new URL(entryUrl);
  return new Promise((resolve, reject) => {
    http
      .get({ host: pageUrl.hostname, port: Number(pageUrl.port), path: "/", agent: false }, (incoming) => {
        let body = "";
        incoming.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        incoming.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}

/** A user who opens the page, then submits each round of fields in turn. */
function scriptUser(submitRounds: ISecretEntrySubmittedField[][], pageSeen: { html?: string; replies: IPageReply[] }) {
  harness.browserScript = async (options) => {
    void (async () => {
      pageSeen.html = await getPage(options.url);
      for (const submittedFields of submitRounds) {
        pageSeen.replies.push(await postFromPage(options.url, "/submit", { fields: submittedFields }));
      }
    })();
    return { opened: true };
  };
}

function createFakeGateway(existingSecretIdsByName: Record<string, string> = {}) {
  const writes: Array<{ kind: string; secretId?: string; secretWrite: IProjectSecretWrite }> = [];
  const gateway: IProjectSecretGateway = {
    readProjectName: async () => "dev.to project",
    listSecretIdsByName: async () => new Map(Object.entries(existingSecretIdsByName)),
    createSecret: async (secretWrite) => {
      writes.push({ kind: "create", secretWrite: secretWrite });
      return `new-${secretWrite.name}`;
    },
    updateSecret: async (secretId, secretWrite) => {
      writes.push({ kind: "update", secretId: secretId, secretWrite: secretWrite });
      return secretId;
    },
  };
  return { gateway: gateway, writes: writes };
}

function createInMemoryKeyStore(): ISecretSafeKeyStore {
  let storedDataKey: Buffer | null = null;
  return {
    backend: SecretSafeKeyStoreBackend.WindowsDpapi,
    readDataKey: async () => storedDataKey,
    writeDataKey: async (dataKey) => {
      storedDataKey = Buffer.from(dataKey);
    },
  };
}

beforeEach(() => {
  harness.homeDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-secret-entry-"));
  harness.loggedCalls = [];
  harness.telemetryEvents = [];
  harness.browserScript = undefined;
  const sharedKeyStore = createInMemoryKeyStore();
  harness.keyStoreFactory = () => sharedKeyStore;
  harness.gateway = createFakeGateway().gateway;
});

afterEach(() => {
  fs.rmSync(harness.homeDir, { recursive: true, force: true });
});

describe("requestSecretEntry — project destination", () => {
  it("creates new secrets, replaces a same-name one after warning on the page, and returns ids only", async () => {
    const fakeGateway = createFakeGateway({ devto_password: "existing-password-id" });
    const pageSeen: { html?: string; replies: IPageReply[] } = { replies: [] };
    scriptUser([[{ name: "devto_email", value: "me@example.com" }, { name: "devto_password", value: SENTINEL_VALUE }]], pageSeen);

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in to dev.to to publish the post",
        fields: [
          { name: "devto_email", description: "dev.to email", isMasked: false, source: SecretEntryFieldSource.Typed },
          { name: "devto_password", description: "dev.to password", isMasked: true, source: SecretEntryFieldSource.Typed },
        ],
      },
      { createProjectSecretGateway: () => fakeGateway.gateway },
    );

    expect(entryOutcome).toEqual({
      status: SecretEntryStatus.Created,
      destination: SecretEntryDestination.Project,
      projectId: PROJECT_ID,
      fields: [
        { name: "devto_email", outcome: SecretEntryFieldOutcome.Created, secretId: "new-devto_email" },
        { name: "devto_password", outcome: SecretEntryFieldOutcome.Updated, secretId: "existing-password-id" },
      ],
    });
    expect(fakeGateway.writes.map((write) => [write.kind, write.secretWrite.name])).toEqual([
      ["create", "devto_email"],
      ["update", "devto_password"],
    ]);
    expect(pageSeen.html).toContain("dev.to project");
    expect(pageSeen.html).toContain("Sign in to dev.to to publish the post");
    expect(pageSeen.html).toContain('type="password"');
    expect(pageSeen.html).toContain("A secret named devto_password already exists; saving replaces it.");
    expect(pageSeen.html).not.toContain("A secret named devto_email already exists");
  });

  it("collects a secret that is not a sign-in, such as an API key, under a generic heading", async () => {
    const fakeGateway = createFakeGateway();
    const pageSeen: { html?: string; replies: IPageReply[] } = { replies: [] };
    scriptUser([[{ name: "openai_api_key", value: SENTINEL_VALUE }]], pageSeen);

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Call the OpenAI API from the test run",
        fields: [{ name: "openai_api_key", description: "OpenAI API key", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { createProjectSecretGateway: () => fakeGateway.gateway },
    );

    expect(entryOutcome).toEqual({
      status: SecretEntryStatus.Created,
      destination: SecretEntryDestination.Project,
      projectId: PROJECT_ID,
      fields: [{ name: "openai_api_key", outcome: SecretEntryFieldOutcome.Created, secretId: "new-openai_api_key" }],
    });
    expect(pageSeen.html).toContain(`<title>${SECRET_ENTRY_PAGE_HEADING} — Muggle AI</title>`);
    expect(pageSeen.html).toContain(`<h1>${SECRET_ENTRY_PAGE_HEADING}</h1>`);
    expect(pageSeen.html).not.toMatch(/credential/i);
  });

  it("returns cancelled and stores nothing when the user cancels", async () => {
    const fakeGateway = createFakeGateway();
    harness.browserScript = async (options) => {
      void postFromPage(options.url, "/cancel", {});
      return { opened: true };
    };

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in",
        fields: [{ name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { createProjectSecretGateway: () => fakeGateway.gateway },
    );

    expect(entryOutcome).toEqual({
      status: SecretEntryStatus.Cancelled,
      destination: SecretEntryDestination.Project,
      projectId: PROJECT_ID,
      fields: [],
    });
    expect(fakeGateway.writes).toEqual([]);
  });

  it("returns timed-out and stores nothing when nobody submits", async () => {
    const fakeGateway = createFakeGateway();
    harness.browserScript = async () => ({ opened: true });

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in",
        timeoutSeconds: 1,
        fields: [{ name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { createProjectSecretGateway: () => fakeGateway.gateway },
    );

    expect(entryOutcome.status).toBe(SecretEntryStatus.TimedOut);
    expect(entryOutcome.fields).toEqual([]);
    expect(fakeGateway.writes).toEqual([]);
  });

  it("returns browser-not-opened with the entry URL, and the form still accepts the user's values", async () => {
    const fakeGateway = createFakeGateway();
    harness.browserScript = async () => ({ opened: false });

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in",
        fields: [{ name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { createProjectSecretGateway: () => fakeGateway.gateway },
    );

    expect(entryOutcome.status).toBe(SecretEntryStatus.Failed);
    expect(entryOutcome.reason).toBe(SecretEntryFailureReason.BrowserNotOpened);
    expect(entryOutcome.entryUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#.+/);

    const submitReply = await postFromPage(entryOutcome.entryUrl as string, "/submit", {
      fields: [{ name: "login_password", value: "hunter2" }],
    });
    expect(JSON.parse(submitReply.body).status).toBe("created");
    expect(fakeGateway.writes.map((write) => write.secretWrite.name)).toEqual(["login_password"]);
  });

  it("returns project-unavailable when the project's secrets cannot be read", async () => {
    const failingGateway: IProjectSecretGateway = {
      ...createFakeGateway().gateway,
      listSecretIdsByName: async () => {
        throw new GatewayError({ code: McpErrorCode.NOT_FOUND, message: "Project not found", statusCode: 404 });
      },
    };

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in",
        fields: [{ name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { createProjectSecretGateway: () => failingGateway },
    );

    expect(entryOutcome).toMatchObject({
      status: SecretEntryStatus.Failed,
      reason: SecretEntryFailureReason.ProjectUnavailable,
      error: "Could not read the project's secrets: Muggle AI answered 404 (NOT_FOUND).",
    });
  });

  it("reports an upload failure from the upstream status only, never from the request", async () => {
    const pageSeen: { html?: string; replies: IPageReply[] } = { replies: [] };
    const rejectingGateway: IProjectSecretGateway = {
      ...createFakeGateway().gateway,
      createSecret: async () => {
        throw new GatewayError({ code: McpErrorCode.INVALID_ARGUMENT, message: `bad value ${SENTINEL_VALUE}`, statusCode: 400 });
      },
    };
    scriptUser([[{ name: "login_password", value: SENTINEL_VALUE }]], pageSeen);
    harness.browserScript = ((originalScript) => async (options: { url: string }) => {
      const opening = await originalScript(options);
      setTimeout(() => void postFromPage(options.url, "/cancel", {}), 300);
      return opening;
    })(harness.browserScript);

    const entryOutcome = await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in",
        fields: [{ name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { createProjectSecretGateway: () => rejectingGateway },
    );

    expect(entryOutcome.status).toBe(SecretEntryStatus.Failed);
    expect(entryOutcome.fields).toEqual([
      {
        name: "login_password",
        outcome: SecretEntryFieldOutcome.Failed,
        error: "Upload failed: Muggle AI answered 400 (INVALID_ARGUMENT).",
      },
    ]);
    expect(JSON.stringify(pageSeen.replies)).not.toContain(SENTINEL_VALUE);
  });

  it("rejects a malformed request before serving anything", async () => {
    const typedField = { name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed };
    await expect(
      requestSecretEntry({ destination: SecretEntryDestination.Project, purpose: "p", fields: [typedField] }),
    ).rejects.toThrow("projectId is required");
    await expect(
      requestSecretEntry({
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "p",
        fields: [{ ...typedField, source: SecretEntryFieldSource.File }],
      }),
    ).rejects.toThrow("only the safe destination supports");
    await expect(
      requestSecretEntry({ destination: SecretEntryDestination.Safe, purpose: "p", fields: [typedField, typedField] }),
    ).rejects.toThrow("named twice");
  });
});

describe("requestSecretEntry — safe destination", () => {
  it("seals a typed value in the safe and returns its ref", async () => {
    const pageSeen: { html?: string; replies: IPageReply[] } = { replies: [] };
    scriptUser([[{ name: "devto_password", value: SENTINEL_VALUE }]], pageSeen);

    const entryOutcome = await requestSecretEntry({
      destination: SecretEntryDestination.Safe,
      purpose: "Keep the dev.to password on this machine",
      fields: [{ name: "devto_password", description: "dev.to password", isMasked: true, source: SecretEntryFieldSource.Typed }],
    });

    expect(entryOutcome).toEqual({
      status: SecretEntryStatus.Created,
      destination: SecretEntryDestination.Safe,
      fields: [{ name: "devto_password", ref: "safe:devto_password", outcome: SecretEntryFieldOutcome.Created }],
    });
    expect(findSecretSafeEntry("devto_password")?.kind).toBe(SecretSafeEntryKind.Value);
    expect(await resolveSecretSafeRef("safe:devto_password")).toBe(SENTINEL_VALUE);
    expect(pageSeen.html).toContain("Local safe on this computer");
  });

  it("verifies a dotenv file entry, lets the user correct the key, and records the location without the value", async () => {
    const envPath = path.join(harness.homeDir, "app.env");
    fs.writeFileSync(envPath, `API_TOKEN=${SENTINEL_VALUE}\n`);
    const pageSeen: { html?: string; replies: IPageReply[] } = { replies: [] };
    scriptUser(
      [
        [{ name: "api_token", filePath: envPath, fileKey: "WRONG_KEY" }],
        [{ name: "api_token", filePath: envPath, fileKey: "API_TOKEN" }],
      ],
      pageSeen,
    );

    const entryOutcome = await requestSecretEntry({
      destination: SecretEntryDestination.Safe,
      purpose: "Use the API token from the app's env file",
      fields: [
        {
          name: "api_token",
          description: "API token",
          isMasked: true,
          source: SecretEntryFieldSource.File,
          fileHint: envPath,
        },
      ],
    });

    expect(JSON.parse(pageSeen.replies[0].body)).toMatchObject({
      status: "incomplete",
      fields: [{ name: "api_token", outcome: "failed", error: `WRONG_KEY is not set in ${envPath}.` }],
    });
    expect(entryOutcome.status).toBe(SecretEntryStatus.Created);
    expect(findSecretSafeEntry("api_token")).toMatchObject({ kind: SecretSafeEntryKind.File, filePath: envPath, fileKey: "API_TOKEN" });
    expect(pageSeen.html).toContain(`value="${envPath.replace(/&/g, "&amp;")}"`);
    expect(fs.readFileSync(getSecretSafeIndexPath(), "utf8")).not.toContain(SENTINEL_VALUE);
    expect(await resolveSecretSafeRef("safe:api_token")).toBe(SENTINEL_VALUE);
  });

  it("returns safe-unavailable, with no plaintext fallback, when no credential store works", async () => {
    harness.keyStoreFactory = () => {
      throw new SecretSafeUnavailableError("No supported credential store on aix.");
    };

    const entryOutcome = await requestSecretEntry({
      destination: SecretEntryDestination.Safe,
      purpose: "Keep it local",
      fields: [{ name: "devto_password", description: "dev.to password", isMasked: true, source: SecretEntryFieldSource.Typed }],
    });

    expect(entryOutcome).toMatchObject({
      status: SecretEntryStatus.Failed,
      reason: SecretEntryFailureReason.SafeUnavailable,
    });
    expect(fs.existsSync(getSecretSafeIndexPath())).toBe(false);
  });
});

describe("sentinel: a value never leaves the form's path", () => {
  it("is absent from the tool result, logs, telemetry and the safe's index for both destinations", async () => {
    const fakeGateway = createFakeGateway();
    harness.gateway = fakeGateway.gateway;
    const pageSeen: { html?: string; replies: IPageReply[] } = { replies: [] };

    scriptUser([[{ name: "login_password", value: SENTINEL_VALUE }]], pageSeen);
    const projectToolOutput = await executeTool(
      "muggle-local-secret-entry-request",
      {
        projectId: PROJECT_ID,
        purpose: "Sign in",
        fields: [{ name: "login_password", description: "Password" }],
      },
      "corr-project",
    );

    scriptUser([[{ name: "login_password", value: SENTINEL_VALUE }]], pageSeen);
    const safeToolOutput = await executeTool(
      "muggle-local-secret-entry-request",
      {
        destination: "safe",
        purpose: "Keep it local",
        fields: [{ name: "login_password", description: "Password" }],
      },
      "corr-safe",
    );
    const safeListOutput = await executeTool("muggle-local-secret-safe-list", {}, "corr-list");

    expect(JSON.parse(projectToolOutput.content).status).toBe("created");
    expect(JSON.parse(safeToolOutput.content).fields[0].ref).toBe("safe:login_password");
    expect(fakeGateway.writes[0].secretWrite.value).toBe(SENTINEL_VALUE);
    expect(await resolveSecretSafeRef("safe:login_password")).toBe(SENTINEL_VALUE);

    expect(JSON.stringify([projectToolOutput, safeToolOutput, safeListOutput])).not.toContain(SENTINEL_VALUE);
    expect(JSON.stringify(harness.loggedCalls)).not.toContain(SENTINEL_VALUE);
    expect(harness.telemetryEvents.length).toBeGreaterThan(0);
    expect(JSON.stringify(harness.telemetryEvents)).not.toContain(SENTINEL_VALUE);
    expect(fs.readFileSync(getSecretSafeIndexPath(), "utf8")).not.toContain(SENTINEL_VALUE);
    expect(JSON.stringify(harness.loggedCalls)).not.toMatch(/127\.0\.0\.1:\d+\/#/);
  });
});

describe("open-browser display URL", () => {
  it("is passed so the token-carrying URL is never what gets logged", async () => {
    const openings: Array<IBrowserOpenOptions> = [];
    const openBrowserUrl = async (options: IBrowserOpenOptions): Promise<IBrowserOpenResult> => {
      openings.push(options);
      void postFromPage(options.url, "/cancel", {});
      return { opened: true };
    };

    await requestSecretEntry(
      {
        destination: SecretEntryDestination.Project,
        projectId: PROJECT_ID,
        purpose: "Sign in",
        fields: [{ name: "login_password", description: "Password", isMasked: true, source: SecretEntryFieldSource.Typed }],
      },
      { openBrowserUrl: openBrowserUrl, createProjectSecretGateway: () => createFakeGateway().gateway },
    );

    expect(openings[0].url).toContain("#");
    expect(openings[0].displayUrl).toBe(openings[0].url.split("#")[0]);
  });
});
