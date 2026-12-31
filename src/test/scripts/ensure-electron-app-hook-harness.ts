import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const toBashPath = (windowsOrPosixPath: string): string => windowsOrPosixPath.replace(/\\/g, "/");

const ensureElectronAppScriptPath = toBashPath(
  fileURLToPath(new URL("../../../plugin/scripts/ensure-electron-app.sh", import.meta.url)),
);

/** Whether a bash binary is on PATH; hook suites skip without one. */
export const isBashAvailable: boolean = (() => {
  try {
    execFileSync("bash", ["-c", "true"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

/**
 * Creates a throwaway home with the runner and version caches pre-warmed, so a hook run
 * exercises only the context-injection body.
 * @returns The absolute path of the new home directory.
 */
export function makeWarmHookHome(): string {
  const home = mkdtempSync(join(tmpdir(), "muggle-hook-"));
  mkdirSync(join(home, ".cache", "muggle"), { recursive: true });
  writeFileSync(join(home, ".cache", "muggle", "electron-app-checked"), "");
  writeFileSync(join(home, ".cache", "muggle", "version-check"), "1.0.0|1.0.0");
  return home;
}

/**
 * Writes a JSON file under the home's `.muggle-ai` directory.
 * @param home - Home created by {@link makeWarmHookHome}.
 * @param relativePath - Path below `.muggle-ai`, e.g. `taste/profile.json`.
 * @param contents - Value serialized as the file body.
 */
export function writeMuggleDataFile(home: string, relativePath: string, contents: unknown): void {
  const filePath = join(home, ".muggle-ai", relativePath);
  mkdirSync(join(filePath, ".."), { recursive: true });
  writeFileSync(filePath, JSON.stringify(contents, null, 2), "utf-8");
}

/**
 * Runs the SessionStart hook with the given home and returns the context it injects.
 * @param home - Home created by {@link makeWarmHookHome}.
 * @param payload - The SessionStart payload on standard input; none by default.
 * @returns The hook's `additional_context` text.
 */
export function runEnsureElectronAppHook(home: string, payload: string = ""): string {
  const stdout = execFileSync("bash", [ensureElectronAppScriptPath], {
    input: payload,
    env: {
      ...process.env,
      HOME: toBashPath(home),
      USERPROFILE: home,
      CLAUDE_PLUGIN_ROOT: "",
      CURSOR_PLUGIN_ROOT: "",
    },
    encoding: "utf-8",
  });
  return (JSON.parse(stdout) as { additional_context: string }).additional_context;
}
