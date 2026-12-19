import { describe, expect, it } from "vitest";

import { describeElectronSpawnFailure } from "../mcp/local/services/spawn-failure-message.js";

const LOGS_DIR = "/home/me/.muggle-ai/sessions/run-1";

const spawnUnknown = Object.assign(new Error("spawn UNKNOWN"), {
  code: "UNKNOWN",
}) as NodeJS.ErrnoException;

describe("describeElectronSpawnFailure", () => {
  it("explains the Smart App Control block on a Windows spawn UNKNOWN", () => {
    const message = describeElectronSpawnFailure({
      error: spawnUnknown,
      electronAppPath: "C:/Users/me/.muggle-ai/electron-app/1.5.1/MuggleAI.exe",
      platform: "win32",
      logsDir: LOGS_DIR,
    });
    expect(message).toContain("spawn UNKNOWN");
    expect(message).toContain("Smart App Control");
    expect(message).toContain("MuggleAI.exe");
    expect(message).toContain("Smart App Control > Off");
  });

  it("treats EPERM on Windows as the same block", () => {
    const message = describeElectronSpawnFailure({
      error: Object.assign(new Error("spawn EPERM"), { code: "EPERM" }) as NodeJS.ErrnoException,
      electronAppPath: "C:/x/MuggleAI.exe",
      platform: "win32",
      logsDir: LOGS_DIR,
    });
    expect(message).toContain("Smart App Control");
  });

  it("gives unrelated Windows errors the logs and the retry-then-report step, not the App Control story", () => {
    const message = describeElectronSpawnFailure({
      error: Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }) as NodeJS.ErrnoException,
      electronAppPath: "C:/x/MuggleAI.exe",
      platform: "win32",
      logsDir: LOGS_DIR,
    });
    expect(message.split("\n")[0]).toBe("Failed to start electron-app: spawn ENOENT");
    expect(message).not.toContain("Smart App Control");
    expect(message).toContain(LOGS_DIR);
  });

  it("names the binary, the logs and the next step on non-Windows platforms, without blaming App Control", () => {
    const message = describeElectronSpawnFailure({
      error: spawnUnknown,
      electronAppPath: "/x/MuggleAI",
      platform: "linux",
      logsDir: LOGS_DIR,
    });
    expect(message.split("\n")[0]).toBe("Failed to start electron-app: spawn UNKNOWN");
    expect(message).not.toContain("Smart App Control");
    expect(message).toContain("Binary: /x/MuggleAI");
    expect(message).toContain(`Logs: ${LOGS_DIR}`);
    expect(message).toContain("Run again. If it stops the same way, report it with `muggle-remote-bug-report-create`");
  });
});
