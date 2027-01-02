import { spawn, spawnSync } from "child_process";
import { WATCH_COMMAND_MAX_BUFFER_BYTES, WATCH_COMMAND_TIMEOUT_MS } from "./constants.js";
import type { CommandRunner } from "./types.js";

/**
 * Runs an executable with no shell and no console window, keeping stdout even on
 * a non-zero exit: `gh api graphql` exits 1 when one PR in a batch errors while
 * still printing every other PR's data.
 */
/** Block the calling thread for `durationMs`; a tick is synchronous end to end. */
export function blockFor(durationMs: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, durationMs);
}

export const defaultCommandRunner: CommandRunner = (executable, args, options) => {
  if (options?.detached) {
    try {
      const child = spawn(executable, args, {
        cwd: options.cwd, env: options.env, windowsHide: true, detached: true, stdio: "ignore", shell: false,
      });
      child.on("error", () => undefined);
      child.unref();
      return child.pid === undefined ? null : { exitCode: 0, stdout: "" };
    } catch {
      return null;
    }
  }
  const spawned = spawnSync(executable, args, {
    cwd: options?.cwd,
    env: options?.env,
    encoding: "utf-8",
    maxBuffer: WATCH_COMMAND_MAX_BUFFER_BYTES,
    stdio: ["ignore", "pipe", options?.isStderrCaptured || options?.isStderrSeparated ? "pipe" : "ignore"],
    timeout: options?.timeoutMs ?? WATCH_COMMAND_TIMEOUT_MS,
    windowsHide: true,
  });
  if (spawned.error || spawned.status === null) return null;
  if (options?.isStderrSeparated) return { exitCode: spawned.status, stdout: spawned.stdout, stderr: spawned.stderr };
  return { exitCode: spawned.status, stdout: options?.isStderrCaptured ? `${spawned.stdout}${spawned.stderr}` : spawned.stdout };
};
