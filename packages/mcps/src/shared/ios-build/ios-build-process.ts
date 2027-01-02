/** Runs a build command to completion. */

import { spawn } from "node:child_process";
import * as fs from "node:fs";

import { DEVELOPER_DIR_ENV_VAR } from "../ios-toolchain/index.js";
import { IOS_BUILD_DIRECTORY_ENV_VAR, IOS_BUILD_SHELL, IOS_BUILD_STOP_GRACE_MS } from "./ios-build-constants.js";
import type { IIosBuildProcessRequest, IIosBuildProcessResult } from "./ios-build-types.js";

export function runIosBuildProcess(request: IIosBuildProcessRequest): Promise<IIosBuildProcessResult> {
  const { cancellationSignal } = request;
  if (cancellationSignal?.aborted) {
    return Promise.resolve({ exitCode: null, isTimedOut: false, isCancelled: true });
  }
  return new Promise((resolve) => {
    const logDescriptor = fs.openSync(request.logFile, "w");
    const child = spawn(IOS_BUILD_SHELL, ["-c", request.command], {
      cwd: request.workingDirectory,
      env: {
        ...process.env,
        [DEVELOPER_DIR_ENV_VAR]: request.developerDirectory,
        [IOS_BUILD_DIRECTORY_ENV_VAR]: request.buildDirectory,
      },
      stdio: ["ignore", logDescriptor, logDescriptor],
      // Its own process group, so stopping it also stops what it started.
      detached: true,
      windowsHide: true,
    });
    fs.closeSync(logDescriptor);

    let isTimedOut = false;
    let isCancelled = false;
    let killTimer: NodeJS.Timeout | undefined;
    const signalGroup = (signal: NodeJS.Signals): void => {
      if (child.pid === undefined) {
        return;
      }
      try {
        process.kill(-child.pid, signal);
      } catch {
        // The group has already ended.
      }
    };
    const stop = (): void => {
      signalGroup("SIGTERM");
      killTimer ??= setTimeout(() => signalGroup("SIGKILL"), IOS_BUILD_STOP_GRACE_MS);
    };
    const cancel = (): void => {
      isCancelled = true;
      stop();
    };
    const timeoutTimer = setTimeout(() => {
      isTimedOut = true;
      stop();
    }, request.timeoutMs);
    const finish = (exitCode: number | null): void => {
      clearTimeout(timeoutTimer);
      clearTimeout(killTimer);
      cancellationSignal?.removeEventListener("abort", cancel);
      const isStopped = isCancelled || isTimedOut;
      resolve({ exitCode: isStopped ? null : exitCode, isTimedOut: isTimedOut && !isCancelled, isCancelled: isCancelled });
    };

    cancellationSignal?.addEventListener("abort", cancel, { once: true });
    child.once("error", () => finish(null));
    child.once("exit", finish);
  });
}
