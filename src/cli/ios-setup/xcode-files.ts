/** The real folders behind the Xcode install. */

import * as fs from "node:fs";
import * as path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { removeAbandonedPartials } from "./driver-install.js";
import { XCODE_WAIT_POLL_MS } from "./ios-setup-constants.js";
import type { IDownloadEntry, IXcodeFiles } from "./ios-setup-types.js";

function readEntry(directory: string, name: string): IDownloadEntry[] {
  try {
    return [{ name: name, sizeBytes: fs.statSync(path.join(directory, name)).size }];
  } catch {
    return [];
  }
}

function canWrite(directory: string): boolean {
  try {
    fs.accessSync(directory, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function createXcodeFiles(rootDirectory: string): IXcodeFiles {
  return {
    listFiles: (directory) => {
      try {
        return fs.readdirSync(directory).flatMap((name) => readEntry(directory, name));
      } catch {
        return undefined;
      }
    },
    canWrite: canWrite,
    createStagingDirectory: () => {
      fs.mkdirSync(rootDirectory, { recursive: true });
      removeAbandonedPartials(rootDirectory);
      const directory = path.join(rootDirectory, `xcode.partial-${process.pid}`);
      fs.rmSync(directory, { recursive: true, force: true });
      fs.mkdirSync(directory);
      return directory;
    },
    removeDirectory: (directory) => fs.rmSync(directory, { recursive: true, force: true }),
    wait: () => sleep(XCODE_WAIT_POLL_MS),
  };
}
