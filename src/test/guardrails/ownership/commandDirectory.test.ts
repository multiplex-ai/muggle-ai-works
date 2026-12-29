import { resolve } from "path";
import { describe, expect, it } from "vitest";
import { resolveCommandDirectory } from "../../../guardrails/ownership/commandDirectory.js";

const SESSION_DIRECTORY = resolve("/work/session");

describe("resolveCommandDirectory", () => {
  it.each([
    ["pnpm test", SESSION_DIRECTORY],
    ["git commit -m 'cdn fix' && pnpm test", SESSION_DIRECTORY],
    ["cd app && pnpm test", resolve(SESSION_DIRECTORY, "app")],
    ["cd ../other && cd app && pnpm test", resolve(SESSION_DIRECTORY, "../other/app")],
    ['cd -- "/work/my app"; pnpm test', resolve("/work/my app")],
    ["(cd app && pnpm test)", resolve(SESSION_DIRECTORY, "app")],
    ["Set-Location -LiteralPath app; pnpm test", resolve(SESSION_DIRECTORY, "app")],
  ])("reads where %s works", (command, directory) => {
    expect(resolveCommandDirectory(command, SESSION_DIRECTORY)).toBe(directory);
  });

  it.each([
    "cd $APP && pnpm test",
    "cd ~/app && pnpm test",
    "cd - && pnpm test",
    "cd $(git rev-parse --show-toplevel) && pnpm test",
    "pnpm build && cd app && pnpm test",
    "cd app && pnpm test; cd ../other && pnpm test",
    'bash -c "cd app && pnpm test"',
  ])("answers unknown rather than guess for %s", (command) => {
    expect(resolveCommandDirectory(command, SESSION_DIRECTORY)).toBeUndefined();
  });

  it.runIf(process.platform === "win32")("reads Git Bash's drive paths", () => {
    expect(resolveCommandDirectory("cd /c/work/app && pnpm test", SESSION_DIRECTORY)).toBe(resolve("C:/work/app"));
  });
});
