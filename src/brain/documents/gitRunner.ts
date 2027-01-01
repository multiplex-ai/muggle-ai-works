import { spawnSync } from "child_process";
import { GIT_LOCAL_TIMEOUT_MS, GIT_MAX_OUTPUT_BYTES, KEPT_GIT_VARIABLE } from "./constants.js";
import type { GitRunner } from "./types.js";

// Hooks and filesystem monitors are programs the user's own configuration may name for every repository.
const SAFE_CONFIGURATION = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "credential.interactive=false"];

function buildEnvironment(): NodeJS.ProcessEnv {
  // A git hook's own GIT_DIR or GIT_INDEX_FILE would point these commands at the user's repository.
  const kept = Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name) || KEPT_GIT_VARIABLE.test(name));
  return {
    ...Object.fromEntries(kept),
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    SSH_ASKPASS_REQUIRE: "never",
    GCM_INTERACTIVE: "never",
    GIT_OPTIONAL_LOCKS: "0",
  };
}

function findSshCommand(environment: NodeJS.ProcessEnv, cwd: string): string | undefined {
  if (environment.GIT_SSH_COMMAND) return environment.GIT_SSH_COMMAND;
  const configured = spawnSync("git", ["config", "--get", "core.sshCommand"], {
    cwd: cwd,
    encoding: "utf8",
    env: environment,
    stdio: ["ignore", "pipe", "ignore"],
    timeout: GIT_LOCAL_TIMEOUT_MS,
    windowsHide: true,
  });
  const sshCommand = configured.status === 0 ? configured.stdout.trim() : "";
  // A program named by GIT_SSH may not take ssh's options.
  return sshCommand || (environment.GIT_SSH ? undefined : "ssh");
}

/** Runs git with no shell, prompt or hook, and no protocol but those asked for. */
export const defaultGitRunner: GitRunner = (args, options) => {
  const environment: NodeJS.ProcessEnv = { ...buildEnvironment(), GIT_ALLOW_PROTOCOL: options.protocols ?? "" };
  if (options.protocols !== undefined) {
    const sshCommand = findSshCommand(environment, options.cwd);
    if (sshCommand) environment.GIT_SSH_COMMAND = `${sshCommand} -oBatchMode=yes`;
  }
  const spawned = spawnSync("git", [...SAFE_CONFIGURATION, ...args], {
    cwd: options.cwd,
    env: environment,
    input: options.input ?? "",
    maxBuffer: GIT_MAX_OUTPUT_BYTES,
    stdio: ["pipe", "pipe", "ignore"],
    timeout: options.timeoutMs,
    windowsHide: true,
  });
  return spawned.error || spawned.status === null ? null : { exitCode: spawned.status, stdout: spawned.stdout };
};
