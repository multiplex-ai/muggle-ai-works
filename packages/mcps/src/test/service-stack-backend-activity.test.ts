/** Tests for counting backend executions on a leased stack as runs, and for who may mark a tracked service external. */

import * as fs from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GitCommandRunner } from "../shared/checkout-freshness-types.js";
import type { IStackLease, IStackRecord } from "../shared/service-stack/service-stack-types.js";

const HOME_ENV_VAR = os.platform() === "win32" ? "USERPROFILE" : "HOME";
const PROBE_ENV = "MUGGLE_STACK_BACKEND_PROBE";
const SHA_A = "a".repeat(40);

let tempHome: string;
let savedHome: string | undefined;
let savedProbe: string | undefined;

beforeEach(() => {
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-stack-backend-test-"));
  savedHome = process.env[HOME_ENV_VAR];
  savedProbe = process.env[PROBE_ENV];
  process.env[HOME_ENV_VAR] = tempHome;
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  if (savedHome === undefined) delete process.env[HOME_ENV_VAR];
  else process.env[HOME_ENV_VAR] = savedHome;
  if (savedProbe === undefined) delete process.env[PROBE_ENV];
  else process.env[PROBE_ENV] = savedProbe;
  fs.rmSync(tempHome, { recursive: true, force: true });
});

async function loadStack() {
  return await import("../shared/service-stack/index.js");
}

async function loadConstants() {
  return await import("../shared/service-stack/service-stack-constants.js");
}

function normalized(directory: string): string {
  const resolved = path.resolve(directory);
  return os.platform() === "win32" ? resolved.toLowerCase() : resolved;
}

const git: GitCommandRunner = async (args, cwd) => {
  if (args[1] === "--show-toplevel") return cwd;
  if (args[1] === "HEAD") return SHA_A;
  return null;
};

function lease(overrides: Partial<IStackLease> & { port: number }): IStackLease {
  const { port, ...rest } = overrides;
  return { cwd: "/a", needs: [{ port: port, runDir: "/a", headSha: SHA_A }], grantedAt: 0, lastSeenAt: 0, ...rest };
}

function recordOf(leases: IStackLease[]): IStackRecord {
  return { leases: leases, queue: [], portFreedAt: {} };
}

/** A Studio execution node stand-in answering `GET /executions` with however many executions `activeCount` holds. */
async function startExecutionNode(activeCount: { value: number }): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((request, response) => {
    if (request.url !== "/executions") {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ active: [], totalActive: activeCount.value }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => await new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/**
 * A Studio execution node with its JWT boundary on, as the cloud-workflow dev stack runs it: `GET /executions` answers
 * 401 and the public `GET /health` reports `activeCount` under `activeExecutions.localActiveExecutions`.
 */
async function startAuthEnforcingExecutionNode(
  activeCount: { value: number },
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer((request, response) => {
    if (request.url === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ status: "healthy", activeExecutions: { localActiveExecutions: activeCount.value } }));
      return;
    }
    response.writeHead(401, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "Unauthorized" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: async () => await new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("markBackendActivity", () => {
  it("stamps every lease claiming a busy port as having just run", async () => {
    const { markBackendActivity } = await loadStack();
    const record = recordOf([lease({ port: 3001, lastRunEndedAt: 10 }), lease({ cwd: "/b", port: 3000 })]);

    const marked = markBackendActivity({ record: record, now: 5_000, isPortBusy: (port) => port === 3001 });

    expect(marked.leases[0]).toMatchObject({ lastSeenAt: 5_000, lastRunEndedAt: 5_000 });
    expect(marked.leases[1]).toBe(record.leases[1]);
  });

  it("returns the same record when no claimed port is busy, so a decision that changes nothing commits nothing", async () => {
    const { markBackendActivity } = await loadStack();
    const record = recordOf([lease({ port: 3001 })]);

    expect(markBackendActivity({ record: record, now: 5_000, isPortBusy: () => false })).toBe(record);
  });

  it("keeps a lease past its idle window while its stack executes, and ends it the idle window after the last one", async () => {
    const { decideStackReap, markBackendActivity } = await loadStack();
    const { IDLE_RELEASE_MS } = await loadConstants();
    const lastLocalRunEnded = 1_000_000;
    const idleLease = lease({ port: 3001, grantedAt: 0, lastSeenAt: lastLocalRunEnded, lastRunEndedAt: lastLocalRunEnded });
    const afterIdleWindow = lastLocalRunEnded + IDLE_RELEASE_MS + 1;

    const busyAtReap = markBackendActivity({ record: recordOf([idleLease]), now: afterIdleWindow, isPortBusy: () => true });
    expect(decideStackReap({ record: busyAtReap, now: afterIdleWindow, isAlive: () => true })).toBeNull();

    const quietSoonAfter = afterIdleWindow + IDLE_RELEASE_MS - 1;
    expect(decideStackReap({ record: busyAtReap, now: quietSoonAfter, isAlive: () => true })).toBeNull();

    const quietPastWindow = afterIdleWindow + IDLE_RELEASE_MS + 1;
    expect(decideStackReap({ record: busyAtReap, now: quietPastWindow, isAlive: () => true })?.leases).toEqual([]);
  });
});

describe("readBackendExecutionCount", () => {
  it("reads totalActive off a Studio execution node", async () => {
    const { readBackendExecutionCount } = await loadStack();
    const activeCount = { value: 2 };
    const node = await startExecutionNode(activeCount);
    try {
      expect(await readBackendExecutionCount(node.port)).toBe(2);
      activeCount.value = 0;
      expect(await readBackendExecutionCount(node.port)).toBe(0);
    } finally {
      await node.close();
    }
  });

  it("reads the health count off a node whose JWT boundary refuses the execution listing", async () => {
    const { readBackendExecutionCount } = await loadStack();
    const activeCount = { value: 3 };
    const node = await startAuthEnforcingExecutionNode(activeCount);
    try {
      expect(await readBackendExecutionCount(node.port)).toBe(3);
      activeCount.value = 0;
      expect(await readBackendExecutionCount(node.port)).toBe(0);
    } finally {
      await node.close();
    }
  });

  it("reads 0 from a port that is not an execution node or has nothing listening", async () => {
    const { readBackendExecutionCount } = await loadStack();
    const plainServer = http.createServer((_request, response) => response.writeHead(200).end("<html></html>"));
    await new Promise<void>((resolve) => plainServer.listen(0, "127.0.0.1", resolve));
    const plainPort = (plainServer.address() as AddressInfo).port;
    try {
      expect(await readBackendExecutionCount(plainPort)).toBe(0);
    } finally {
      await new Promise<void>((resolve) => plainServer.close(() => resolve()));
    }
    expect(await readBackendExecutionCount(plainPort)).toBe(0);
  });
});

describe("readBusyStackPorts", () => {
  it("reads each claimed port once and reports the busy ones", async () => {
    const { readBusyStackPorts } = await loadStack();
    const readExecutionCount = vi.fn(async (port: number) => (port === 3001 ? 1 : 0));
    const record = recordOf([lease({ port: 3001 }), lease({ cwd: "/b", port: 3001 }), lease({ cwd: "/c", port: 5050 })]);

    const isPortBusy = await readBusyStackPorts({ record: record, readExecutionCount: readExecutionCount });

    expect(readExecutionCount).toHaveBeenCalledTimes(2);
    expect(isPortBusy(3001)).toBe(true);
    expect(isPortBusy(5050)).toBe(false);
  });

  it("reads nothing while the probe is switched off", async () => {
    process.env[PROBE_ENV] = "off";
    const { readBusyStackPorts } = await loadStack();

    const isPortBusy = await readBusyStackPorts({ record: recordOf([lease({ port: 3001 })]) });

    expect(isPortBusy(3001)).toBe(false);
  });
});

describe("a lease whose stack runs a local prompt-service's backend workflows", () => {
  it("holds while the execution node runs them and ends the idle window after the last, with no local run recorded", async () => {
    delete process.env[PROBE_ENV];
    const { IDLE_RELEASE_MS, SERVE_WINDOW_MS } = await loadConstants();
    const activeCount = { value: 1 };
    const node = await startExecutionNode(activeCount);
    try {
      const { claimServiceStack, readServiceStackStatus, reapServiceStack } = await loadStack();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(1_000_000);
      await claimServiceStack({
        cwd: "/wt/ps",
        needs: [{ port: node.port, runDir: "/wt/ps" }],
        runGit: git,
        lookUpPullRequest: async () => null,
      });

      vi.setSystemTime(1_000_000 + SERVE_WINDOW_MS + 60_000);
      await reapServiceStack();
      expect((await readServiceStackStatus()).leases.map((held) => held.cwd)).toEqual([normalized("/wt/ps")]);

      activeCount.value = 0;
      vi.setSystemTime(1_000_000 + SERVE_WINDOW_MS + 60_000 + IDLE_RELEASE_MS - 1_000);
      await reapServiceStack();
      expect((await readServiceStackStatus()).leases).toHaveLength(1);

      vi.setSystemTime(1_000_000 + SERVE_WINDOW_MS + 60_000 + IDLE_RELEASE_MS + 1_000);
      await reapServiceStack();
      expect((await readServiceStackStatus()).leases).toEqual([]);
    } finally {
      await node.close();
    }
  });
});

describe("a lease whose stack runs backend workflows on an execution node with its JWT boundary on", () => {
  it("holds past its idle window while the node reports executions on its health check", async () => {
    delete process.env[PROBE_ENV];
    const { IDLE_RELEASE_MS, SERVE_WINDOW_MS } = await loadConstants();
    const activeCount = { value: 1 };
    const node = await startAuthEnforcingExecutionNode(activeCount);
    try {
      const { claimServiceStack, readServiceStackStatus, reapServiceStack } = await loadStack();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(1_000_000);
      await claimServiceStack({
        cwd: "/wt/ps",
        needs: [{ port: node.port, runDir: "/wt/ps" }],
        runGit: git,
        lookUpPullRequest: async () => null,
      });

      vi.setSystemTime(1_000_000 + SERVE_WINDOW_MS + IDLE_RELEASE_MS + 60_000);
      await reapServiceStack();
      expect((await readServiceStackStatus()).leases.map((held) => held.cwd)).toEqual([normalized("/wt/ps")]);

      activeCount.value = 0;
      vi.setSystemTime(1_000_000 + SERVE_WINDOW_MS + 2 * IDLE_RELEASE_MS + 120_000);
      await reapServiceStack();
      expect((await readServiceStackStatus()).leases).toEqual([]);
    } finally {
      await node.close();
    }
  });
});

describe("tracked service origin", () => {
  it("honours external only on a service prepare did not launch", async () => {
    const { isUserStartedService } = await loadStack();

    expect(isUserStartedService({ port: 3000, pid: 1, external: true })).toBe(true);
    expect(isUserStartedService({ port: 3000, pid: 1, external: true, log: "/logs/web.log" })).toBe(false);
    expect(isUserStartedService({ port: 3000, pid: 1, external: true, launcherPid: 7 })).toBe(false);
    expect(isUserStartedService({ port: 3000, pid: 1, log: "/logs/web.log" })).toBe(false);
  });

  it("treats a prepare-launched service flagged external as prepare's to stop, as the ps#1262 tracking files were", async () => {
    const trackingDir = path.join(tempHome, ".muggle-ai", "prepare", "running");
    fs.mkdirSync(trackingDir, { recursive: true });
    fs.writeFileSync(
      path.join(trackingDir, "wt-ps.json"),
      JSON.stringify({
        source: "/wt/ps",
        services: [
          {
            name: "muggle-ai-prompt-service",
            dir: "/wt/ps",
            command: "node node_modules\\tsx\\dist\\cli.mjs src/index.ts",
            port: 5050,
            pid: process.pid,
            headSha: SHA_A,
            startedAt: "2026-12-01T23:13:06Z",
            log: "/home/.muggle-ai/prepare/logs/wt-ps/muggle-ai-prompt-service.log",
            external: true,
          },
          { name: "hand-started-api", dir: "/wt/api", port: 8080, pid: process.pid, headSha: SHA_A, external: true },
        ],
      }),
    );
    const { readServiceStackStatus } = await loadStack();

    const services = (await readServiceStackStatus()).services;

    expect(services.find((service) => service.port === 5050)?.isExternal).toBe(false);
    expect(services.find((service) => service.port === 8080)?.isExternal).toBe(true);
  });
});
