import { spawn } from "child_process";
import { isAllowedExecutablePresent, isExecutableAllowed, scrubChildEnvironment } from "../service-isolation/child-process-policy.js";
import { isPathGuardActive } from "../service-isolation/path-guard.js";
import { closeSync, openSync } from "../service-isolation/guarded-fs.js";
import { join, win32 } from "path";
import { resolveWatchPreferences } from "../pr-watch/watchPreferences.js";
import { SERVICE_LOOP_OUTPUT_FILE } from "../pr-watch/constants.js";
import { PR_WATCH_ARM_SCRIPT_RELATIVE_PATH, SERVICE_WATCH_LISTENER } from "./constants.js";
import { findShippedFile } from "./service-installer.js";
import type { CommandRunner, ServiceLoopLauncher } from "./types.js";

// `bash` on a Windows PATH is as likely WSL's as Git's, so Git Bash is found
// beside git.exe or in its standard install dirs instead.
function windowsGitBashCandidates(runCommand: CommandRunner, env: NodeJS.ProcessEnv): string[] {
  const gitExecutables = (runCommand("where", ["git"])?.stdout ?? "").split(/\r?\n/).filter(Boolean);
  const installRoots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA && win32.join(env.LOCALAPPDATA, "Programs")];
  return [
    ...(env.MUGGLE_HOOK_BASH ? [env.MUGGLE_HOOK_BASH] : []),
    ...gitExecutables.map((gitExecutable) => win32.join(win32.dirname(gitExecutable), "..", "bin", "bash.exe")),
    ...installRoots.flatMap((installRoot) => (installRoot ? [win32.join(installRoot, "Git", "bin", "bash.exe")] : [])),
  ];
}

/** The bash a PR watch loop runs under: Git Bash on Windows, `bash` elsewhere; null when Windows has none. */
export function resolveLoopBash(platform: NodeJS.Platform, runCommand: CommandRunner, env: NodeJS.ProcessEnv): string | null {
  if (platform !== "win32") return "bash";
  return windowsGitBashCandidates(runCommand, env).find((candidate) => isAllowedExecutablePresent(candidate)) ?? null;
}

// Git Bash reads a backslash in an argument as an escape, so paths go over with forward slashes.
function toBashPath(nativePath: string): string {
  return nativePath.replace(/\\/g, "/");
}

/**
 * A launcher that runs `pr-watch-arm.sh` detached, so the loop outlives the
 * tick and answers to no session. The loop records the watch as its listener,
 * and the arm claims the slot for the owner the caller names: the environment's
 * session id is withheld, so the slot is never claimed for whoever ran the tick.
 */
export function createServiceLoopLauncher(platform: NodeJS.Platform, runCommand: CommandRunner, env: NodeJS.ProcessEnv = process.env): ServiceLoopLauncher {
  return (slotDir, pr, baseBranch, ownerSessionId) => {
    const bash = resolveLoopBash(platform, runCommand, env);
    const armScript = findShippedFile(PR_WATCH_ARM_SCRIPT_RELATIVE_PATH);
    if (!bash || !armScript || !isExecutableAllowed(bash)) return false;
    const lifetimeSeconds = resolveWatchPreferences().watcherLifetimeSeconds;
    // Under the standing service the loop gets the same trimmed environment as every other child.
    const baseEnv = isPathGuardActive() ? scrubChildEnvironment(env) : env;
    const loopEnv: NodeJS.ProcessEnv = { ...baseEnv, MUGGLE_PR_WATCH_LISTENER: SERVICE_WATCH_LISTENER };
    delete loopEnv.CLAUDE_CODE_SESSION_ID;
    if (loopEnv.MUGGLE_PR_WATCH_MAX_LIFETIME === undefined && lifetimeSeconds !== undefined) {
      loopEnv.MUGGLE_PR_WATCH_MAX_LIFETIME = String(lifetimeSeconds);
    }
    const args = [
      toBashPath(armScript),
      "--slot",
      toBashPath(slotDir),
      "--repo",
      pr.repo,
      "--pr",
      String(pr.number),
      "--base",
      baseBranch,
      "--owner",
      ownerSessionId,
    ];
    let outputFd: number | undefined;
    try {
      outputFd = openSync(join(slotDir, SERVICE_LOOP_OUTPUT_FILE), "w");
      const child = spawn(bash, args, { cwd: slotDir, detached: true, stdio: ["ignore", outputFd, outputFd], env: loopEnv, windowsHide: true });
      child.on("error", () => undefined);
      child.unref();
      return child.pid !== undefined;
    } catch {
      return false;
    } finally {
      if (outputFd !== undefined) closeSync(outputFd);
    }
  };
}
