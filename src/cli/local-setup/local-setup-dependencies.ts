/**
 * The real machine behind `muggle local setup`: processes, Ollama's HTTP API, the disk, the host
 * install, Muggle sign-in, and the model-source service.
 */

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { statfs } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  applyLlmSourceSelectionWithEndpointCheck,
  assertDeviceCodeClientProvisioned,
  describeLlmSourceStatus,
  getActiveRuntimeTarget,
  getAuthService,
  resolveApiKey,
  performLogin,
  probeLocalModelImage,
  resolveLlmSourceStatus,
} from "../../../packages/mcps/src/index.js";
import { currentHostPathEnvironment, detectInstalledHosts } from "../../../packages/mcps/src/shared/hosts/host-catalog.js";
import { previewHostConfigInstall } from "../../../packages/mcps/src/shared/hosts/host-config-writer.js";
import { formatHostConfigResult, installHosts } from "../host.js";

import type {
  ICommandOutcome,
  ICommandRequest,
  ILocalSetupDependencies,
  IMuggleSignInOutcome,
} from "./local-setup-types.js";

/**
 * Run one external command to completion. Never throws: a missing executable comes back as `spawnErrorCode`.
 * @param request - The command, its arguments, timeout, and whether its output streams to stderr.
 */
export function runExternalCommand(request: ICommandRequest): Promise<ICommandOutcome> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    // Streamed output goes to stderr so `--json` keeps stdout to the one JSON document.
    const child = spawn(request.command, [...request.args], {
      env: request.env ?? process.env,
      stdio: request.showsOutput ? ["inherit", process.stderr, process.stderr] : ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const timer = setTimeout(() => child.kill(), request.timeoutMs);
    child.stdout?.setEncoding("utf-8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.setEncoding("utf-8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({ exitCode: null, stdout: stdout, stderr: stderr, spawnErrorCode: error.code });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode: exitCode, stdout: stdout, stderr: stderr });
    });
  });
}

function startDetachedProcess(command: string, args: readonly string[]): void {
  const child = spawn(command, [...args], { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => undefined);
  child.unref();
}

/**
 * Bytes available on the drive holding a directory, reading its nearest existing ancestor since the
 * model store may not exist before Ollama's first pull.
 */
export async function readFreeDiskBytes(directory: string): Promise<number | undefined> {
  let existingDirectory = path.resolve(directory);
  while (!existsSync(existingDirectory) && path.dirname(existingDirectory) !== existingDirectory) {
    existingDirectory = path.dirname(existingDirectory);
  }
  try {
    const fileSystemStats = await statfs(existingDirectory);
    return fileSystemStats.bavail * fileSystemStats.bsize;
  } catch {
    return undefined;
  }
}

function writeModelfileToTempDirectory(contents: string): string {
  const modelfileDirectory = mkdtempSync(path.join(os.tmpdir(), "muggle-modelfile-"));
  const modelfilePath = path.join(modelfileDirectory, "Modelfile");
  writeFileSync(modelfilePath, contents, "utf-8");
  return modelfilePath;
}

async function isSignedInToMuggle(): Promise<boolean> {
  try {
    return (await getAuthService().getRenewedAuthStatus()).authenticated || resolveApiKey() !== null;
  } catch {
    return resolveApiKey() !== null;
  }
}

async function signInToMuggle(): Promise<IMuggleSignInOutcome> {
  try {
    assertDeviceCodeClientProvisioned(getActiveRuntimeTarget());
    process.stderr.write("Signing in to Muggle AI: a browser window opens to finish it.\n");
    const loginOutcome = await performLogin();
    if (loginOutcome.success) {
      return { isSignedIn: true };
    }
    const visitHint = loginOutcome.deviceCodeResponse
      ? `; finish it at ${loginOutcome.deviceCodeResponse.verificationUriComplete}`
      : "";
    return { isSignedIn: false, failureReason: `${loginOutcome.error ?? "sign-in did not complete"}${visitHint}` };
  } catch (error) {
    return { isSignedIn: false, failureReason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * The dependencies a real run uses.
 */
export function createLocalSetupDependencies(): ILocalSetupDependencies {
  return {
    hostFacts: {
      platform: process.platform,
      architecture: process.arch,
      totalMemoryBytes: os.totalmem(),
      homeDirectory: os.homedir(),
      env: process.env,
    },
    runCommand: runExternalCommand,
    startDetached: startDetachedProcess,
    fetchEndpoint: (url, init) => fetch(url, init),
    readFreeDiskBytes: readFreeDiskBytes,
    isPathPresent: existsSync,
    writeModelfile: writeModelfileToTempDirectory,
    removeModelfile: (modelfilePath) => rmSync(path.dirname(modelfilePath), { recursive: true, force: true }),
    pause: (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs)),
    harness: {
      previewHostInstall: () => {
        const pathEnvironment = currentHostPathEnvironment();
        return detectInstalledHosts(pathEnvironment).map((entry) => previewHostConfigInstall(entry, pathEnvironment));
      },
      installHosts: () => installHosts([], currentHostPathEnvironment()),
      isSignedIn: isSignedInToMuggle,
      signIn: signInToMuggle,
      formatHostResult: formatHostConfigResult,
    },
    modelSource: {
      readStatus: () => resolveLlmSourceStatus(),
      probeImage: (target) => probeLocalModelImage(target),
      applySelection: (selection) => applyLlmSourceSelectionWithEndpointCheck(selection),
      describeStatus: describeLlmSourceStatus,
    },
  };
}
