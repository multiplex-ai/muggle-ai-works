/** Identifies the app being built and where its build files go. */

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import type { GitCommandRunner } from "../checkout-freshness-types.js";
import { IOS_ROOT_DIRECTORY_NAME } from "../ios-toolchain/index.js";
import {
  IOS_BUILD_COMMANDS_DIRECTORY_NAME,
  IOS_BUILD_FINGERPRINT_LENGTH,
  IOS_BUILDS_DIRECTORY_NAME,
} from "./ios-build-constants.js";
import type { IIosBuildTarget } from "./ios-build-types.js";

function computeDigest(parts: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, IOS_BUILD_FINGERPRINT_LENGTH);
}

export async function resolveIosBuildTarget(directory: string, runGit: GitCommandRunner): Promise<IIosBuildTarget> {
  const appDirectory = fs.realpathSync(path.resolve(directory));
  const [checkoutRoot, repositoryKey] = await Promise.all([
    runGit(["rev-parse", "--show-toplevel"], appDirectory),
    runGit(["rev-parse", "--path-format=absolute", "--git-common-dir"], appDirectory),
  ]);
  const root = checkoutRoot ? path.resolve(checkoutRoot) : appDirectory;
  return {
    appDirectory: appDirectory,
    checkoutRoot: root,
    repositoryKey: repositoryKey ?? appDirectory,
    relativeAppDirectory: path.relative(root, appDirectory).split(path.sep).join("/"),
  };
}

export function computeIosBuildFingerprint(target: IIosBuildTarget, command: string, appPath?: string): string {
  return computeDigest([target.repositoryKey, target.relativeAppDirectory, command, appPath ?? ""]);
}

export function getIosBuildCommandFile(dataDirectory: string, target: IIosBuildTarget): string {
  const recordName = computeDigest([target.repositoryKey, target.relativeAppDirectory]);
  return path.join(dataDirectory, IOS_ROOT_DIRECTORY_NAME, IOS_BUILD_COMMANDS_DIRECTORY_NAME, `${recordName}.json`);
}

/** Separate for each checkout, so worktrees never test each other's app. */
export function getIosBuildDirectory(dataDirectory: string, target: IIosBuildTarget): string {
  return path.join(dataDirectory, IOS_ROOT_DIRECTORY_NAME, IOS_BUILDS_DIRECTORY_NAME, computeDigest([target.appDirectory]));
}
