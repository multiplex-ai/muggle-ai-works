import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { testPreflightCommand, iosBuildCommand } = vi.hoisted(() => ({
  testPreflightCommand: vi.fn(),
  iosBuildCommand: vi.fn(),
}));

vi.mock("../../cli/test-preflight.js", () => ({ testPreflightCommand: testPreflightCommand }));
vi.mock("../../cli/ios-build.js", () => ({ iosBuildCommand: iosBuildCommand }));

import { runCli } from "../../../packages/commands/src/cli/run-cli.js";
import { getHelpGuidance } from "../../cli/help.js";

const IOS_COMMANDS = ["test-preflight", "ios-build"];
const originalArguments = process.argv;

let output: string;
let errorOutput: string;
let exitCodes: unknown[];

async function runMuggle(...args: string[]): Promise<void> {
  process.argv = ["node", "muggle", ...args];
  await runCli();
}

beforeEach(() => {
  output = "";
  errorOutput = "";
  exitCodes = [];
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    output += String(text);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((text) => {
    errorOutput += String(text);
    return true;
  });
  vi.spyOn(process, "exit").mockImplementation((code) => {
    exitCodes.push(code);
    throw new Error("process exited");
  });
});

afterEach(() => {
  process.argv = originalArguments;
  vi.restoreAllMocks();
  testPreflightCommand.mockReset();
  iosBuildCommand.mockReset();
});

describe("iOS command registration", () => {
  it("passes the changed files and every flag to test-preflight", async () => {
    await runMuggle(
      ...["test-preflight", "app/Main.swift", "web/index.html", "--cwd", "/repo", "--target", "ios"],
      ...["--location", "here", "--unattended", "--json"],
    );
    expect(testPreflightCommand.mock.calls[0].slice(0, 2)).toEqual([
      ["app/Main.swift", "web/index.html"],
      { cwd: "/repo", target: "ios", location: "here", unattended: true, json: true },
    ]);
  });

  it("runs test-preflight with no files named", async () => {
    await runMuggle("test-preflight");
    expect(testPreflightCommand.mock.calls[0].slice(0, 2)).toEqual([[], {}]);
  });

  it("passes every flag to ios-build, keeping a command's own dashes", async () => {
    await runMuggle(
      ...["ios-build", "--app-dir", "app", "--command", "make app --fast", "--app-path", "out/Shop.app"],
      ...["--approve", "abc123", "--json"],
    );
    expect(iosBuildCommand.mock.calls[0][0]).toEqual({
      appDir: "app",
      command: "make app --fast",
      appPath: "out/Shop.app",
      approve: "abc123",
      json: true,
    });
  });

  it.each([
    [["test-preflight", "--nope"], "unknown option '--nope'"],
    [["test-preflight", "--target"], "argument missing"],
    [["ios-build", "--nope"], "unknown option '--nope'"],
    [["ios-build", "--approve"], "argument missing"],
    [["ios-build", "stray"], "too many arguments"],
  ])("rejects %j on stderr without running anything", async (args, message) => {
    await expect(runMuggle(...args)).rejects.toThrow("process exited");
    expect(exitCodes[0]).toBe(1);
    expect(errorOutput).toContain(message);
    expect(output).toBe("");
    expect(testPreflightCommand).not.toHaveBeenCalled();
    expect(iosBuildCommand).not.toHaveBeenCalled();
  });

  it("says in ios-build's help that Xcode is the user's own step", async () => {
    await expect(runMuggle("ios-build", "--help")).rejects.toThrow("process exited");
    expect(exitCodes[0]).toBe(0);
    expect(output.replace(/\s+/g, " ")).toContain("You install Xcode yourself");
  });

  it("lists each command in the guide and the README", () => {
    const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf-8");
    for (const command of IOS_COMMANDS) {
      expect(getHelpGuidance()).toContain(`muggle ${command}`);
      expect(readme).toContain(`muggle ${command}`);
    }
  });
});
