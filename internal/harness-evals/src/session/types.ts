import type { IInstallEvalRuntime } from "../install/types.js";

/** The side effects a Load or Use run needs: the Install runtime's, plus creating the workspace directory. */
export interface IHarnessEvalRuntime extends IInstallEvalRuntime {
  createDirectory: (directoryPath: string) => void;
}

/** A throwaway home whose harness config registers the eval recording server, and the workspace to run in. */
export interface IHarnessSession {
  isolatedHome: string;
  /** Directory the harness runs in; trusted when the driver needs a trust decision. */
  workspaceDirectory: string;
  /** NDJSON trace the recording server appends each request to. */
  traceFilePath: string;
  childEnvironment: NodeJS.ProcessEnv;
}

/** How a harness session is configured. */
export interface IHarnessSessionOptions {
  /** Absolute path of the built `bin/muggle.js`. */
  muggleCliPath: string;
}
