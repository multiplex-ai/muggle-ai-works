/**
 * Type definitions for `muggle local setup`.
 */

import type {
  ILlmSourceSelection,
  ILlmSourceStatus,
  ILocalModelCheckTarget,
  ILocalModelImageProbeReport,
  LocalModelEndpointFetcher,
} from "../../../packages/mcps/src/index.js";
import type { IHostConfigResult } from "../../../packages/mcps/src/shared/hosts/types.js";

/** Flags of `muggle local setup`. */
export interface ILocalSetupOptions {
  /** Print the plan and change nothing. */
  dryRun?: boolean;
  /** Skip the one confirmation. */
  yes?: boolean;
  /** Print the plan and results as JSON. */
  json?: boolean;
  /** Model to run instead of the machine's tier. */
  model?: string;
  /** OpenAI-compatible endpoint of a team server, used instead of Ollama on this machine. */
  baseUrl?: string;
}

/** The GPU a model would run on. */
export enum GpuVendor {
  Nvidia = "nvidia",
  /** Apple Silicon's GPU, sharing the machine's unified memory. */
  AppleSilicon = "apple-silicon",
  /** No GPU a tier covers. */
  None = "none",
}

/**
 * What the machine offers a local model.
 *
 * Output shape: `{ platform: "win32", architecture: "x64", gpuVendor: "nvidia", gpuName: "NVIDIA GeForce RTX 5090", gpuMemoryGb: 32, systemMemoryGb: 64, freeDiskGb: 812, modelStoreDirectory: "C:\\Users\\me\\.ollama\\models" }`
 */
export interface IMachineProfile {
  platform: NodeJS.Platform;
  architecture: string;
  gpuVendor: GpuVendor;
  gpuName?: string;
  /** Dedicated memory for NVIDIA, unified memory for Apple Silicon, 0 otherwise; rounded to whole GB. */
  gpuMemoryGb: number;
  systemMemoryGb: number;
  /** Space available on the drive holding the model store; absent when it could not be read. */
  freeDiskGb?: number;
  /** Where Ollama keeps pulled models. */
  modelStoreDirectory: string;
}

/** An NVIDIA GPU as nvidia-smi reports it. */
export interface INvidiaGpu {
  name: string;
  memoryGb: number;
}

/** Whether Muggle measured a model with Studio on this class of machine. */
export enum ModelMeasurement {
  Measured = "measured",
  NotMeasured = "not-measured",
}

/** One row of the tier table: a class of machine and the model it gets. */
export interface IModelTier {
  /** The class of machine, as the plan names it. */
  label: string;
  gpuVendor: GpuVendor;
  minimumGpuMemoryGb: number;
  model: string;
  measurement: ModelMeasurement;
  /** Why this model, as the plan states it. */
  basis: string;
}

/**
 * The model the setup will run, and why.
 *
 * Output shape: `{ model: "qwen3.8:27b", measurement: "measured", reason: "NVIDIA GPU, 24 GB or more. Measured: ...", sizeOnDiskGb: 17 }`
 */
export interface IModelChoice {
  /** Absent when no measured model fits and none was named. */
  model?: string;
  measurement: ModelMeasurement;
  reason: string;
  /** Absent when the size is not known before the pull. */
  sizeOnDiskGb?: number;
}

/** The seven setup steps, in the order they run. */
export enum LocalSetupStepId {
  Machine = "machine",
  Ollama = "ollama",
  Model = "model",
  Speed = "speed",
  Harness = "harness",
  Studio = "studio",
  ClaudeCode = "claude-code",
}

/** A step's state when the plan was made. */
export enum LocalSetupStepState {
  /** Its result is already in place; the run skips it. */
  InPlace = "in-place",
  /** The run performs it. */
  ToRun = "to-run",
  /** It does not apply to this setup, e.g. Ollama when a team server is named. */
  NotApplicable = "not-applicable",
}

/** How a step ended in a run. */
export enum LocalSetupStepOutcome {
  Done = "done",
  /** Already in place; nothing was changed. */
  Skipped = "skipped",
  Failed = "failed",
  NotApplicable = "not-applicable",
  /** An earlier step failed, so this one never started. */
  NotRun = "not-run",
}

/** One step as the plan shows it. */
export interface IPlannedStep {
  stepId: LocalSetupStepId;
  title: string;
  state: LocalSetupStepState;
  /** What is in place, or what the run will do. */
  action: string;
}

/** A plan and what its steps need to run; no context when no model was chosen. */
export interface IPreparedLocalSetup {
  plan: ILocalSetupPlan;
  context?: ILocalSetupContext;
}

/** One step as the run reports it. */
export interface IStepReport {
  stepId: LocalSetupStepId;
  title: string;
  outcome: LocalSetupStepOutcome;
  detail: string;
}

/** What a step's run ended with, before the runner adds its id and title. */
export interface IStepRunOutcome {
  isSuccessful: boolean;
  detail: string;
}

/**
 * Everything the setup will do, shown before anything changes.
 *
 * Output shape: `{ machine: {...}, choice: {...}, modelTag: "muggle-qwen3.8-27b", studioBaseUrl: "http://localhost:11434/v1", isTeamServer: false, steps: [...], launchCommand: "ollama launch claude --model muggle-qwen3.8-27b", summaryLines: ["..."] }`
 */
export interface ILocalSetupPlan {
  machine: IMachineProfile;
  choice: IModelChoice;
  /** The model name Studio and Claude Code are given: the derived tag locally, the named model on a team server. */
  modelTag?: string;
  studioBaseUrl: string;
  isTeamServer: boolean;
  steps: IPlannedStep[];
  /** The command that opens Claude Code on the local model; absent on a team server. */
  launchCommand?: string;
  /** The plan as printed, for a front-end to relay verbatim. */
  summaryLines: string[];
}

/**
 * A finished run.
 *
 * Output shape: `{ plan: {...}, steps: [{ stepId: "ollama", title: "Ollama", outcome: "skipped", detail: "..." }], isComplete: true, closingLine: "Done. ..." }`
 */
export interface ILocalSetupReport {
  plan: ILocalSetupPlan;
  steps: IStepReport[];
  isComplete: boolean;
  closingLine: string;
}

/** One external command to run. */
export interface ICommandRequest {
  command: string;
  args: readonly string[];
  timeoutMs: number;
  /** Stream the command's output to stderr instead of capturing it, for installs and pulls the user watches. */
  showsOutput?: boolean;
  env?: NodeJS.ProcessEnv;
}

/** A finished external command. */
export interface ICommandOutcome {
  /** Exit status; null when the process never started or was killed. */
  exitCode: number | null;
  stdout: string;
  stderr: string;
  /** Error code when the process could not be spawned, e.g. `ENOENT`. */
  spawnErrorCode?: string;
}

/** Runs one external command to completion. Never throws. */
export type CommandRunner = (request: ICommandRequest) => Promise<ICommandOutcome>;

/** The machine facts the setup reads from the operating system. */
export interface ILocalSetupHostFacts {
  platform: NodeJS.Platform;
  architecture: string;
  totalMemoryBytes: number;
  homeDirectory: string;
  env: NodeJS.ProcessEnv;
}

/** Outcome of signing in to Muggle AI. */
export interface IMuggleSignInOutcome {
  isSignedIn: boolean;
  failureReason?: string;
}

/** The existing host install and sign-in, as the harness step uses them. */
export interface ILocalSetupHarness {
  /** What `muggle host install` would change in every detected harness, without writing. */
  previewHostInstall: () => IHostConfigResult[];
  /** Run `muggle host install` for every detected harness. */
  installHosts: () => IHostConfigResult[];
  isSignedIn: () => Promise<boolean>;
  signIn: () => Promise<IMuggleSignInOutcome>;
  /** One result as a report line. */
  formatHostResult: (hostResult: IHostConfigResult) => string;
}

/** The model-source service, as the Studio step uses it. */
export interface ILocalSetupModelSource {
  readStatus: () => ILlmSourceStatus;
  probeImage: (target: ILocalModelCheckTarget) => Promise<ILocalModelImageProbeReport>;
  /** Save a selection after the service's endpoint check; throws the service's refusal. */
  applySelection: (selection: ILlmSourceSelection) => Promise<ILlmSourceStatus>;
  describeStatus: (status: ILlmSourceStatus) => string;
}

/** Everything the setup touches outside its own logic, injected so tests run nothing real. */
export interface ILocalSetupDependencies {
  hostFacts: ILocalSetupHostFacts;
  runCommand: CommandRunner;
  /** Start a long-lived process that outlives the setup. */
  startDetached: (command: string, args: readonly string[]) => void;
  fetchEndpoint: LocalModelEndpointFetcher;
  readFreeDiskBytes: (directory: string) => Promise<number | undefined>;
  isPathPresent: (absolutePath: string) => boolean;
  writeModelfile: (contents: string) => string;
  removeModelfile: (modelfilePath: string) => void;
  pause: (durationMs: number) => Promise<void>;
  harness: ILocalSetupHarness;
  modelSource: ILocalSetupModelSource;
}

/** What every step reads while inspecting or running. */
export interface ILocalSetupContext {
  dependencies: ILocalSetupDependencies;
  machine: IMachineProfile;
  choice: IModelChoice;
  modelTag: string;
  studioBaseUrl: string;
  isTeamServer: boolean;
}

/** One setup step: how it reads whether its result is in place, and how it brings it about. */
export interface ILocalSetupStep {
  stepId: LocalSetupStepId;
  title: string;
  inspect: (context: ILocalSetupContext) => Promise<Pick<IPlannedStep, "state" | "action">>;
  run: (context: ILocalSetupContext) => Promise<IStepRunOutcome>;
}

/** The terminal question the one confirmation needs. */
export type ConfirmationPrompter = (question: string) => Promise<boolean>;

/** Prints one line of output. */
export type PrintLine = (line: string) => void;

/** What the command reads from and writes to, injected so tests drive it without a terminal. */
export interface ILocalSetupCommandIo {
  dependencies: ILocalSetupDependencies;
  confirm: ConfirmationPrompter;
  /** Whether a person at a terminal can answer the confirmation. */
  isInteractive: boolean;
  print: PrintLine;
  printError: PrintLine;
}

/** A model Ollama has pulled, as `GET /api/tags` lists it. */
export interface IOllamaListedModel {
  name: string;
  sizeBytes: number;
}

/** The fields read from `GET /api/tags`. */
export interface IOllamaTagsBody {
  models?: Array<{ name?: unknown; size?: unknown }>;
}

/** The fields read from `GET /api/ps`. */
export interface IOllamaRunningBody {
  models?: Array<{ name?: unknown; model?: unknown; size?: unknown; size_vram?: unknown }>;
}

/** The fields read from `POST /api/show`. */
export interface IOllamaShowBody {
  parameters?: unknown;
}

/** The timing fields read from a finished `POST /api/generate`; durations are in nanoseconds. */
export interface IOllamaGenerateBody {
  eval_count?: unknown;
  eval_duration?: unknown;
}

/** The fields read from `GET /api/version`. */
export interface IOllamaVersionBody {
  version?: unknown;
}
