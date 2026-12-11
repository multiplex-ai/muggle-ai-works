import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { COMMAND_OUTPUT_MAX_BYTES, ISOLATED_HOME_PREFIX } from "./constants.js";
import type { ICommandRequest, ICommandRun, IInstallEvalRuntime } from "./types.js";

function isWindows (): boolean {
  return process.platform === "win32";
}

/** An argument as cmd.exe passes it through intact: quoted when it holds whitespace or quotes. */
function quoteForWindowsShell (commandArg: string): string {
  return /[\s"]/.test(commandArg) ? `"${commandArg.replace(/"/g, "\\\"")}"` : commandArg;
}

function runCommand (commandRequest: ICommandRequest): ICommandRun {
  // npm installs harness CLIs as .cmd shims on Windows, which only a shell can launch.
  const isShellLaunched = isWindows() && commandRequest.executable !== process.execPath;
  const spawnedRun = spawnSync(
    commandRequest.executable,
    isShellLaunched ? commandRequest.args.map(quoteForWindowsShell) : commandRequest.args,
    {
      env: commandRequest.env,
      cwd: commandRequest.cwd,
      encoding: "utf-8",
      timeout: commandRequest.timeoutMs,
      shell: isShellLaunched,
      // A headless session's stream-json transcript outgrows the 1 MiB default.
      maxBuffer: COMMAND_OUTPUT_MAX_BYTES,
    },
  );
  return {
    exitCode: spawnedRun.status,
    stdout: spawnedRun.stdout ?? "",
    stderr: spawnedRun.stderr ?? (spawnedRun.error ? String(spawnedRun.error) : ""),
  };
}

function isExecutableOnPath (executable: string, env: NodeJS.ProcessEnv): boolean {
  return spawnSync(isWindows() ? "where" : "which", [executable], { env: env, stdio: "ignore" }).status === 0;
}

/** The Install eval's side effects against the real file system and processes. */
export function createNodeInstallEvalRuntime (): IInstallEvalRuntime {
  return {
    baseEnvironment: process.env,
    platform: process.platform,
    runCommand: runCommand,
    isExecutableOnPath: isExecutableOnPath,
    createIsolatedHome: () => mkdtempSync(path.join(tmpdir(), ISOLATED_HOME_PREFIX)),
    removeIsolatedHome: (isolatedHome) => rmSync(isolatedHome, { recursive: true, force: true }),
    readTextFile: (filePath) => (existsSync(filePath) ? readFileSync(filePath, "utf-8") : undefined),
    writeTextFile: (filePath, fileText) => {
      mkdirSync(path.dirname(filePath), { recursive: true });
      writeFileSync(filePath, fileText, "utf-8");
    },
  };
}
