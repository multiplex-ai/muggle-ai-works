import { mkdirSync } from "node:fs";

import { createNodeInstallEvalRuntime } from "../install/node-runtime.js";
import type { IHarnessEvalRuntime } from "./types.js";

/** The Load and Use evals' side effects against the real file system and processes. */
export function createNodeHarnessEvalRuntime (): IHarnessEvalRuntime {
  return {
    ...createNodeInstallEvalRuntime(),
    createDirectory: (directoryPath) => mkdirSync(directoryPath, { recursive: true }),
  };
}
