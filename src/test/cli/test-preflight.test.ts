import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { testPreflightCommand } from "../../cli/test-preflight.js";

let output: string;
let errorOutput: string;
let root: string;

beforeEach(() => {
  output = "";
  errorOutput = "";
  root = mkdtempSync(join(tmpdir(), "test-preflight-cli-"));
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    output += String(text);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((text) => {
    errorOutput += String(text);
    return true;
  });
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  rmSync(root, { recursive: true, force: true });
});

describe("testPreflightCommand", () => {
  it("prints why the target was chosen and the decision", async () => {
    await testPreflightCommand([], { cwd: root, target: "localhost:3000" });

    expect(output).toBe("Web app: you named localhost:3000.\nWeb app: runs under the usual web test rules.\n");
    expect(process.exitCode).toBeUndefined();
  });

  it("prints the whole result as JSON", async () => {
    await testPreflightCommand([], { cwd: root, target: "ios", location: "infrastructure", json: true });

    expect(JSON.parse(output)).toMatchObject({
      outcome: "decided",
      decisions: [{ target: "ios", action: "run-on-infrastructure" }],
    });
  });

  it("asks without failing, and fails when nobody can answer", async () => {
    await testPreflightCommand(["main.go"], { cwd: root });
    expect(output).toContain("Say which one to test.");
    expect(process.exitCode).toBeUndefined();

    await testPreflightCommand(["main.go"], { cwd: root, unattended: true });
    expect(process.exitCode).toBe(1);
  });

  it("refuses a folder that does not exist", async () => {
    await testPreflightCommand([], { cwd: join(root, "missing") });
    expect(errorOutput).toContain(join(root, "missing"));
    expect(output).toBe("");
    expect(process.exitCode).toBe(1);
  });

  it("rejects a location it does not know", async () => {
    await testPreflightCommand([], { cwd: root, target: "ios", location: "moon" });

    expect(output).toBe("");
    expect(errorOutput).toContain("here, infrastructure");
    expect(process.exitCode).toBe(1);
  });
});
