/** The real machine behind the iOS checks. */

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { getDataDir } from "../data-dir.js";
import { IOS_TOOLCHAIN_COMMAND_MAX_OUTPUT_BYTES, IOS_TOOLCHAIN_COMMAND_TIMEOUT_MS } from "./ios-toolchain-constants.js";
import type { IIosToolchainCommand, IIosToolchainCommandResult, IIosToolchainSystem } from "./ios-toolchain-types.js";

function runCommand(request: IIosToolchainCommand): Promise<IIosToolchainCommandResult> {
  return new Promise((resolve) => {
    execFile(
      request.command,
      [...request.args],
      {
        encoding: "utf-8",
        env: { ...process.env, ...request.env },
        maxBuffer: IOS_TOOLCHAIN_COMMAND_MAX_OUTPUT_BYTES,
        timeout: IOS_TOOLCHAIN_COMMAND_TIMEOUT_MS,
        windowsHide: true,
      },
      (error, stdout) => {
        const failureCode = typeof error?.code === "number" ? error.code : null;
        resolve({ exitCode: error ? failureCode : 0, stdout: stdout });
      },
    );
  });
}

function listDirectory(directory: string): string[] {
  try {
    return fs.readdirSync(directory);
  } catch {
    return [];
  }
}

function readTextFile(filePath: string): string | null {
  try {
    return fs.readFileSync(filePath, "utf-8");
  } catch {
    return null;
  }
}

function writeTextFile(filePath: string, contents: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, contents, "utf-8");
}

export function createIosToolchainSystem(): IIosToolchainSystem {
  return {
    platform: process.platform,
    architecture: process.arch,
    homeDirectory: os.homedir(),
    dataDirectory: getDataDir(),
    runCommand: runCommand,
    pathExists: fs.existsSync,
    listDirectory: listDirectory,
    readTextFile: readTextFile,
    writeTextFile: writeTextFile,
    removeFile: (filePath) => fs.rmSync(filePath, { force: true }),
  };
}
