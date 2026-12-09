/** A harness's Install verdict. */
export enum InstallEvalOutcome {
  Passed = "passed",
  Failed = "failed",
  Skipped = "skipped",
}

/** What read the config back: the harness itself, or our parse of the file in its declared format. */
export enum ConfigValidationMethod {
  HarnessCli = "harness-cli",
  ConfigParse = "config-parse",
}

/** One assertion of an Install run. */
export interface IInstallCheck {
  description: string;
  isPassed: boolean;
  detail?: string;
}

/** One harness's Install result. */
export interface IInstallEvalResult {
  hostId: string;
  outcome: InstallEvalOutcome;
  validationMethod?: ConfigValidationMethod;
  checks: IInstallCheck[];
  /** Why the run skipped, or how it validated when it could not use the harness's own CLI. */
  note?: string;
}

/** A child process to run. */
export interface ICommandRequest {
  executable: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}

/** What a finished child process printed and returned. */
export interface ICommandRun {
  /** Null when the process was killed or never started. */
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** The servers a read-back found, and the harness CLI run that listed them when the harness itself did the reading. */
export interface IServerReadBack {
  /** Undefined when the config could not be read back at all. */
  serverNames: string[] | undefined;
  listingRun?: ICommandRun;
}

/** The side effects an Install run needs, injected so the verdict logic runs against fakes. */
export interface IInstallEvalRuntime {
  /** Environment the isolated child environment is built from. */
  baseEnvironment: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  runCommand: (commandRequest: ICommandRequest) => ICommandRun;
  isExecutableOnPath: (executable: string, env: NodeJS.ProcessEnv) => boolean;
  createIsolatedHome: () => string;
  removeIsolatedHome: (isolatedHome: string) => void;
  /** File text, or undefined when the file does not exist. */
  readTextFile: (filePath: string) => string | undefined;
  writeTextFile: (filePath: string, fileText: string) => void;
}

/** How an Install run is configured. */
export interface IInstallEvalOptions {
  /** Absolute path of the built `bin/muggle.js`. */
  muggleCliPath: string;
  /** Fail, rather than fall back to parsing, when a harness with a validator has no CLI installed (CI). */
  isHarnessCliRequired: boolean;
}

/** How an Install run will read the config back, decided before it starts. */
export interface IValidationChoice {
  method: ConfigValidationMethod;
  note?: string;
  /** Present when the run cannot validate at all. */
  failureDetail?: string;
}

/** The JSON report the Install eval writes. */
export interface IInstallEvalReport {
  generatedAt: string;
  results: IInstallEvalResult[];
}

/** Arguments of the Install eval entry point. */
export interface IInstallRunArgs {
  hostIds: string[];
  /** Plan file from the scope resolver; its Install entries name the harnesses. */
  planPath?: string;
  reportPath: string;
  isHarnessCliRequired: boolean;
}
