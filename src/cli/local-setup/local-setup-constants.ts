/**
 * Constants for `muggle local setup`: the tier table, Ollama's endpoints and commands, and the step wording.
 */

import { DEFAULT_LOCAL_LLM_BASE_URL } from "../../../packages/mcps/src/index.js";
import { HostConfigChange } from "../../../packages/mcps/src/shared/hosts/types.js";
import {
  GpuVendor,
  LocalSetupStepId,
  LocalSetupStepOutcome,
  LocalSetupStepState,
  ModelMeasurement,
  type IModelTier,
} from "./local-setup-types.js";

/** The model every measured tier runs. */
export const MEASURED_LOCAL_MODEL = "qwen3.8:27b";

/**
 * Machines Muggle has a model for, most specific first. A model is unlabelled only where Muggle
 * measured it with Studio; models that only fit in memory raise false passes, so none is guessed.
 */
export const MODEL_TIERS: readonly IModelTier[] = [
  {
    label: "NVIDIA GPU, 24 GB or more",
    gpuVendor: GpuVendor.Nvidia,
    minimumGpuMemoryGb: 24,
    model: MEASURED_LOCAL_MODEL,
    measurement: ModelMeasurement.Measured,
    basis: "Measured: 27 of 47 passed against Opus 5.5's 33, 14.1 s a step.",
  },
  {
    label: "Apple Silicon, 64 GB or more",
    gpuVendor: GpuVendor.AppleSilicon,
    minimumGpuMemoryGb: 64,
    model: MEASURED_LOCAL_MODEL,
    measurement: ModelMeasurement.NotMeasured,
    basis: "Not measured by Muggle on Apple Silicon; prompt reading on these chips suggests about 50 s a step.",
  },
];

/** Size on disk of the models the tier table names, in GB, for the plan before a pull. */
export const MODEL_SIZES_ON_DISK_GB: Readonly<Record<string, number>> = {
  [MEASURED_LOCAL_MODEL]: 17,
};

/** Shown when no tier fits and no model was named. */
export const NO_TIER_GUIDANCE =
  "No measured model fits this machine. Muggle measured a model only on NVIDIA GPUs with 24 GB or more, and labels it not measured on Apple Silicon with 64 GB or more. To go ahead anyway, name a model with `--model <tag>`, or point Studio at a team server with `--base-url <url> --model <name>`.";

/** Shown when the user named a model that is not measured on this machine. */
export const NAMED_MODEL_BASIS = "Named with --model; not measured by Muggle.";

/** Prefix of the Ollama tag the setup derives, so its context setting never touches the user's own tags. */
export const DERIVED_MODEL_TAG_PREFIX = "muggle-";

/** Context sizes tried, largest first: Claude Code's system prompt and tools need the larger, Studio's steps fit the smaller. */
export const DERIVED_MODEL_CONTEXT_SIZES: readonly number[] = [65536, 32768];

/** Studio's per-request timeout on a local model: a step on a local GPU can take minutes. */
export const LOCAL_MODEL_REQUEST_TIMEOUT_MS = 300000;

/** Ollama's own HTTP API on this machine, from the endpoint Studio is pointed at. */
export const OLLAMA_SERVER_URL = new URL(DEFAULT_LOCAL_LLM_BASE_URL).origin;

/** Ollama API paths. */
export const OLLAMA_VERSION_PATH = "/api/version";
export const OLLAMA_TAGS_PATH = "/api/tags";
export const OLLAMA_SHOW_PATH = "/api/show";
export const OLLAMA_RUNNING_PATH = "/api/ps";
export const OLLAMA_GENERATE_PATH = "/api/generate";

/** How long the loaded model stays in memory after the setup loads it. */
export const OLLAMA_LOAD_KEEP_ALIVE = "30m";

/** Output speed below which Studio's steps and Claude Code's replies on a local model are too slow to work with. */
export const MINIMUM_TOKENS_PER_SECOND = 60;

/** The speed check's prompt asks for more tokens than the check generates, so every check generates the full count. */
export const SPEED_CHECK_PROMPT = "Count from 1 to 300, separated by spaces.";

/** Tokens the speed check generates: enough that the first token's cost does not skew the rate. */
export const SPEED_CHECK_TOKEN_COUNT = 192;

/** A check Ollama answers without timing is tried once more before the step fails. */
export const SPEED_CHECK_ATTEMPTS = 2;

/** Nanoseconds in a second, for Ollama's durations. */
export const NANOSECONDS_PER_SECOND = 1e9;

/** Executable name of Ollama on the PATH. */
export const OLLAMA_EXECUTABLE = "ollama";

/** Where the Windows installer puts Ollama, below `%LOCALAPPDATA%`; a fresh install is not on this process's PATH yet. */
export const OLLAMA_WINDOWS_INSTALL_SEGMENTS: readonly string[] = ["Programs", "Ollama", "ollama.exe"];

/** Where Ollama keeps models, below the home directory, unless `OLLAMA_MODELS` moves it. */
export const OLLAMA_MODEL_STORE_SEGMENTS: readonly string[] = [".ollama", "models"];

/** Environment variable that moves Ollama's model store. */
export const OLLAMA_MODELS_ENV_VAR = "OLLAMA_MODELS";

/** Ollama's install command on each platform, by the platform's own path. */
export const OLLAMA_INSTALL_COMMANDS: Readonly<Partial<Record<NodeJS.Platform, { command: string; args: readonly string[] }>>> = {
  win32: {
    command: "winget",
    args: ["install", "--exact", "--id", "Ollama.Ollama", "--accept-package-agreements", "--accept-source-agreements"],
  },
  darwin: { command: "brew", args: ["install", "ollama"] },
  linux: { command: "sh", args: ["-c", "curl -fsSL https://ollama.com/install.sh | sh"] },
};

/** How long an install, a pull, or a model load may take. */
export const OLLAMA_INSTALL_TIMEOUT_MS = 1800000;
export const OLLAMA_PULL_TIMEOUT_MS = 7200000;
export const OLLAMA_CREATE_TIMEOUT_MS = 600000;
export const OLLAMA_LOAD_TIMEOUT_MS = 600000;

/** Upper bound for a quick Ollama call: version, tags, show, ps, `--version`. */
export const OLLAMA_QUICK_CALL_TIMEOUT_MS = 10000;

/** How long to wait for a started Ollama to answer, and how often to ask. */
export const OLLAMA_START_WAIT_MS = 60000;
export const OLLAMA_START_POLL_INTERVAL_MS = 1000;

/** The headless prompt that proves Claude Code answers through the local model. */
export const CLAUDE_CODE_PROOF_PROMPT = "Reply with one short sentence confirming you can read this.";

/** Upper bound for Claude Code's headless reply on a local model. */
export const CLAUDE_CODE_PROOF_TIMEOUT_MS = 600000;

/** Longest reply excerpt the report quotes. */
export const CLAUDE_CODE_REPLY_EXCERPT_LENGTH = 120;

/** Host install outcomes that mean the harness step still has a config to write. */
export const HOST_CHANGES_PENDING: readonly HostConfigChange[] = [HostConfigChange.Added, HostConfigChange.Updated];

/** Why the harness step signs in, as the plan states it. */
export const SIGN_IN_REASON = "test cases and recorded scripts live in your Muggle account";

/** What still reaches Muggle's cloud, stated in every plan. */
export const CLOUD_SCOPE_NOTE =
  "Not offline: sign-in, test cases and recorded scripts still use Muggle's cloud.";

/** Step titles, in run order. */
export const LOCAL_SETUP_STEP_TITLES: Readonly<Record<LocalSetupStepId, string>> = {
  [LocalSetupStepId.Machine]: "Machine",
  [LocalSetupStepId.Ollama]: "Ollama",
  [LocalSetupStepId.Model]: "Model",
  [LocalSetupStepId.Speed]: "Speed",
  [LocalSetupStepId.Harness]: "Harness",
  [LocalSetupStepId.Studio]: "Studio",
  [LocalSetupStepId.ClaudeCode]: "Claude Code",
};

/** How each outcome reads in the report. */
export const LOCAL_SETUP_OUTCOME_LABELS: Readonly<Record<LocalSetupStepOutcome, string>> = {
  [LocalSetupStepOutcome.Done]: "done",
  [LocalSetupStepOutcome.Skipped]: "in place",
  [LocalSetupStepOutcome.Failed]: "failed",
  [LocalSetupStepOutcome.NotApplicable]: "not applicable",
  [LocalSetupStepOutcome.NotRun]: "not run",
};

/** How each step state reads in the plan. */
export const LOCAL_SETUP_STEP_STATE_LABELS: Readonly<Record<LocalSetupStepState, string>> = {
  [LocalSetupStepState.InPlace]: "in place",
  [LocalSetupStepState.ToRun]: "to do",
  [LocalSetupStepState.NotApplicable]: "not applicable",
};

/** Steps that only prove something works and write nothing, so they never need the confirmation. */
export const PROOF_ONLY_STEP_IDS: readonly LocalSetupStepId[] = [LocalSetupStepId.Speed, LocalSetupStepId.ClaudeCode];

/** The one confirmation. */
export const CONFIRMATION_QUESTION = "Run these steps? [y/N] ";

/** Shown when the user declines the confirmation. */
export const CONFIRMATION_DECLINED = "Nothing changed.";

/** Shown when a run needs the confirmation but no terminal can answer it. */
export const CONFIRMATION_NEEDS_TERMINAL =
  "`muggle local setup` confirms once before it installs anything. Run it in a terminal, or pass --yes after reading the plan (`muggle local setup --dry-run`).";

/** Bytes in a GB, as the plan reports sizes. */
export const BYTES_PER_GB = 1024 ** 3;

/** NVIDIA's query for each GPU's name and memory in MiB, one CSV line per GPU. */
export const NVIDIA_SMI_EXECUTABLE = "nvidia-smi";
export const NVIDIA_SMI_QUERY_ARGS: readonly string[] = [
  "--query-gpu=name,memory.total",
  "--format=csv,noheader,nounits",
];

/** MiB in a GB, for nvidia-smi's memory figures. */
export const MIB_PER_GB = 1024;
