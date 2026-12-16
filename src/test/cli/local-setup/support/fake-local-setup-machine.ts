import { LlmSource, type ILlmSourceSelection, type ILlmSourceStatus } from "../../../../../packages/mcps/src/index.js";
import { HostConfigChange, HostId, type IHostConfigResult } from "../../../../../packages/mcps/src/shared/hosts/types.js";
import { NANOSECONDS_PER_SECOND } from "../../../../cli/local-setup/local-setup-constants.js";
import type {
  ICommandOutcome,
  ICommandRequest,
  ILocalSetupCommandIo,
  ILocalSetupDependencies,
} from "../../../../cli/local-setup/local-setup-types.js";

// A machine the local-setup suites drive instead of the real one: nothing here spawns a process,
// opens a socket or writes a file.

const GB = 1024 ** 3;
const FAKE_OLLAMA_VERSION = "0.40.21";
const FAKE_MODEL_SIZE_BYTES = 17 * GB;

export interface IFakePulledModel {
  name: string;
  contextLength?: number;
}

export interface IFakeMachineState {
  platform: NodeJS.Platform;
  architecture: string;
  totalMemoryGb: number;
  /** nvidia-smi's CSV; absent means nvidia-smi is not on the PATH. */
  nvidiaSmiOutput?: string;
  freeDiskGb: number;
  isOllamaInstalled: boolean;
  isOllamaRunning: boolean;
  doesInstallSucceed: boolean;
  doesServeStart: boolean;
  doesPullSucceed: boolean;
  pulledModels: IFakePulledModel[];
  /** Share of the loaded model on the GPU, by its context length. */
  gpuShareByContext: Record<number, number>;
  loadedModel?: IFakePulledModel;
  /** What a loaded model generates, as Ollama's timing reports it. */
  tokensPerSecond: number;
  /** How many generate requests answer before Ollama reports timing, as one that dropped mid-load would. */
  untimedGenerateCount: number;
  pendingHostIds: HostId[];
  isSignedIn: boolean;
  doesSignInSucceed: boolean;
  llmStatus: ILlmSourceStatus;
  isImageAccepted: boolean;
  applyRefusal?: string;
  claudeReply: string;
  claudeExitCode: number;
}

export interface IFakeMachine {
  state: IFakeMachineState;
  dependencies: ILocalSetupDependencies;
  commandsRun: ICommandRequest[];
  postedApiPaths: string[];
  startedProcesses: string[][];
  appliedSelections: ILlmSourceSelection[];
  signInCount: number;
  hostInstallCount: number;
  writtenModelfiles: Map<string, string>;
  removedModelfiles: string[];
  /** The environments `ollama launch claude` ran with. */
  launchEnvironments: NodeJS.ProcessEnv[];
  /** The bodies of generate requests that carried a prompt. */
  generateRequests: Array<Record<string, unknown>>;
}

export const RTX_5090_SMI_OUTPUT = "NVIDIA GeForce RTX 5090, 32607\n";

function defaultState(): IFakeMachineState {
  return {
    platform: "win32",
    architecture: "x64",
    totalMemoryGb: 64,
    nvidiaSmiOutput: RTX_5090_SMI_OUTPUT,
    freeDiskGb: 500,
    isOllamaInstalled: false,
    isOllamaRunning: false,
    doesInstallSucceed: true,
    doesServeStart: true,
    doesPullSucceed: true,
    pulledModels: [],
    gpuShareByContext: { 65536: 1, 32768: 1 },
    tokensPerSecond: 220,
    untimedGenerateCount: 0,
    pendingHostIds: [HostId.Cursor],
    isSignedIn: false,
    doesSignInSucceed: true,
    llmStatus: { source: LlmSource.MuggleCredit },
    isImageAccepted: true,
    claudeReply: "I can read this.",
    claudeExitCode: 0,
  };
}

/** Everything already in place for the measured tier on an RTX 5090. */
export function inPlaceState(): Partial<IFakeMachineState> {
  return {
    isOllamaInstalled: true,
    isOllamaRunning: true,
    pulledModels: [{ name: "qwen3.8:27b" }, { name: "muggle-qwen3.8-27b:latest", contextLength: 65536 }],
    pendingHostIds: [],
    isSignedIn: true,
    llmStatus: {
      source: LlmSource.LocalModel,
      localBaseUrl: "http://localhost:11434/v1",
      localModel: "muggle-qwen3.8-27b",
      localRequestTimeoutMs: 300000,
    },
  };
}

function findPulledModel(state: IFakeMachineState, model: string): IFakePulledModel | undefined {
  return state.pulledModels.find((pulledModel) => pulledModel.name === model || pulledModel.name === `${model}:latest`);
}

function commandOutcome(exitCode: number | null, stdout = "", stderr = "", spawnErrorCode?: string): ICommandOutcome {
  return { exitCode: exitCode, stdout: stdout, stderr: stderr, spawnErrorCode: spawnErrorCode };
}

function jsonResponse(status: number, responseBody: unknown): Response {
  return new Response(JSON.stringify(responseBody), { status: status });
}

/** A fake machine, starting from a bare RTX 5090 with nothing installed, then the overrides. */
export function createFakeMachine(overrides: Partial<IFakeMachineState> = {}): IFakeMachine {
  const state: IFakeMachineState = { ...defaultState(), ...overrides };
  const fakeMachine: IFakeMachine = {
    state: state,
    commandsRun: [],
    postedApiPaths: [],
    startedProcesses: [],
    appliedSelections: [],
    signInCount: 0,
    hostInstallCount: 0,
    writtenModelfiles: new Map(),
    removedModelfiles: [],
    launchEnvironments: [],
    generateRequests: [],
    dependencies: undefined as unknown as ILocalSetupDependencies,
  };

  function runOllama(args: readonly string[], request: ICommandRequest): ICommandOutcome {
    if (!state.isOllamaInstalled) {
      return commandOutcome(null, "", "", "ENOENT");
    }
    const [subcommand, ...subcommandArgs] = args;
    if (subcommand === "--version") {
      return commandOutcome(0, `ollama version is ${FAKE_OLLAMA_VERSION}`);
    }
    if (subcommand === "pull") {
      if (!state.doesPullSucceed) {
        return commandOutcome(1, "", "Error: pull model manifest: file does not exist");
      }
      state.pulledModels.push({ name: subcommandArgs[0] });
      return commandOutcome(0);
    }
    if (subcommand === "create") {
      const modelfile = fakeMachine.writtenModelfiles.get(subcommandArgs[2]) ?? "";
      const contextLength = Number(/num_ctx (\d+)/.exec(modelfile)?.[1]);
      state.pulledModels = state.pulledModels.filter((pulledModel) => pulledModel.name !== `${subcommandArgs[0]}:latest`);
      state.pulledModels.push({ name: `${subcommandArgs[0]}:latest`, contextLength: contextLength });
      return commandOutcome(0);
    }
    if (subcommand === "launch") {
      fakeMachine.launchEnvironments.push(request.env ?? {});
      return commandOutcome(state.claudeExitCode, state.claudeReply, state.claudeExitCode === 0 ? "" : "Error: claude not found");
    }
    return commandOutcome(1, "", `unknown ollama command ${subcommand}`);
  }

  async function runCommand(request: ICommandRequest): Promise<ICommandOutcome> {
    fakeMachine.commandsRun.push(request);
    if (request.command === "nvidia-smi") {
      return state.nvidiaSmiOutput === undefined
        ? commandOutcome(null, "", "", "ENOENT")
        : commandOutcome(0, state.nvidiaSmiOutput);
    }
    if (request.command === "ollama" || request.command.endsWith("ollama.exe")) {
      return runOllama(request.args, request);
    }
    if (["winget", "brew", "sh"].includes(request.command)) {
      if (!state.doesInstallSucceed) {
        return commandOutcome(1, "", "Installer failed with 0x80070005");
      }
      state.isOllamaInstalled = true;
      return commandOutcome(0);
    }
    return commandOutcome(null, "", "", "ENOENT");
  }

  async function fetchEndpoint(url: string, init: { body?: unknown }): Promise<Response> {
    const apiPath = new URL(url).pathname;
    const requestBody = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    if (requestBody) {
      fakeMachine.postedApiPaths.push(apiPath);
    }
    if (!state.isOllamaRunning) {
      throw new TypeError("fetch failed");
    }
    if (apiPath === "/api/version") {
      return jsonResponse(200, { version: FAKE_OLLAMA_VERSION });
    }
    if (apiPath === "/api/tags") {
      return jsonResponse(200, { models: state.pulledModels.map((pulledModel) => ({ name: pulledModel.name, size: FAKE_MODEL_SIZE_BYTES })) });
    }
    if (apiPath === "/api/show") {
      const shownModel = findPulledModel(state, String(requestBody?.model));
      if (!shownModel) {
        return jsonResponse(404, { error: "model not found" });
      }
      const parameters = shownModel.contextLength === undefined ? "stop \"<|im_end|>\"" : `num_ctx                        ${shownModel.contextLength}`;
      return jsonResponse(200, { parameters: parameters });
    }
    if (apiPath === "/api/ps") {
      const loadedModel = state.loadedModel;
      if (!loadedModel) {
        return jsonResponse(200, { models: [] });
      }
      const gpuShare = state.gpuShareByContext[loadedModel.contextLength ?? 0] ?? 0;
      return jsonResponse(200, {
        models: [{ name: loadedModel.name, model: loadedModel.name, size: 1000, size_vram: Math.round(1000 * gpuShare) }],
      });
    }
    if (apiPath === "/api/generate") {
      if (requestBody?.keep_alive === 0) {
        state.loadedModel = undefined;
        return jsonResponse(200, { done: true, done_reason: "unload" });
      }
      const loadedModel = findPulledModel(state, String(requestBody?.model));
      if (!loadedModel) {
        return jsonResponse(404, { error: "model not found" });
      }
      state.loadedModel = { ...loadedModel };
      if (typeof requestBody?.prompt !== "string") {
        return jsonResponse(200, { done: true, done_reason: "load" });
      }
      fakeMachine.generateRequests.push(requestBody);
      if (state.untimedGenerateCount > 0) {
        state.untimedGenerateCount -= 1;
        return jsonResponse(200, { done: true });
      }
      const generatedTokenCount = Number((requestBody.options as { num_predict?: number } | undefined)?.num_predict ?? 0);
      return jsonResponse(200, {
        done: true,
        eval_count: generatedTokenCount,
        eval_duration: Math.round((generatedTokenCount / state.tokensPerSecond) * NANOSECONDS_PER_SECOND),
      });
    }
    return jsonResponse(404, {});
  }

  fakeMachine.dependencies = {
    hostFacts: {
      platform: state.platform,
      architecture: state.architecture,
      totalMemoryBytes: state.totalMemoryGb * GB,
      homeDirectory: "/home/fake",
      env: { CLAUDECODE: "1", PATH: "/usr/bin" },
    },
    runCommand: runCommand,
    startDetached: (command, args) => {
      fakeMachine.startedProcesses.push([command, ...args]);
      if (state.doesServeStart) {
        state.isOllamaRunning = true;
      }
    },
    fetchEndpoint: fetchEndpoint as ILocalSetupDependencies["fetchEndpoint"],
    readFreeDiskBytes: async () => state.freeDiskGb * GB,
    isPathPresent: () => false,
    writeModelfile: (contents) => {
      const modelfilePath = `/fake/Modelfile-${fakeMachine.writtenModelfiles.size + 1}`;
      fakeMachine.writtenModelfiles.set(modelfilePath, contents);
      return modelfilePath;
    },
    removeModelfile: (modelfilePath) => {
      fakeMachine.removedModelfiles.push(modelfilePath);
    },
    pause: async () => undefined,
    harness: {
      previewHostInstall: () => state.pendingHostIds.map((hostId) => ({ hostId: hostId, change: HostConfigChange.Added })),
      installHosts: () => {
        fakeMachine.hostInstallCount += 1;
        const hostResults: IHostConfigResult[] = state.pendingHostIds.map((hostId) => ({ hostId: hostId, change: HostConfigChange.Added }));
        state.pendingHostIds = [];
        return hostResults;
      },
      isSignedIn: async () => state.isSignedIn,
      signIn: async () => {
        fakeMachine.signInCount += 1;
        state.isSignedIn = state.doesSignInSucceed;
        return state.doesSignInSucceed ? { isSignedIn: true } : { isSignedIn: false, failureReason: "authorization timed out" };
      },
      formatHostResult: (hostResult) => `  ${hostResult.hostId}: ${hostResult.change}`,
    },
    modelSource: {
      readStatus: () => state.llmStatus,
      probeImage: async () =>
        state.isImageAccepted
          ? { isImageAccepted: true, httpStatus: 200 }
          : { isImageAccepted: false, httpStatus: 400, endpointMessage: "model does not support images" },
      applySelection: async (selection) => {
        if (state.applyRefusal) {
          throw new Error(state.applyRefusal);
        }
        fakeMachine.appliedSelections.push(selection);
        state.llmStatus = {
          source: selection.source,
          localBaseUrl: selection.localBaseUrl,
          localModel: selection.localModel,
          localRequestTimeoutMs: selection.localRequestTimeoutMs,
        };
        return state.llmStatus;
      },
      describeStatus: (status) => `LLM source: local — ${status.localModel} at ${status.localBaseUrl}`,
    },
  };
  return fakeMachine;
}

/** The commands run, as typed. */
export function commandLines(fakeMachine: IFakeMachine): string[] {
  return fakeMachine.commandsRun.map((request) => [request.command, ...request.args].join(" "));
}

export interface ICapturedCommandIo extends ILocalSetupCommandIo {
  printedLines: string[];
  errorLines: string[];
  confirmationQuestions: string[];
}

/** Command IO over a fake machine, capturing what is printed. */
export function createCapturedIo(
  fakeMachine: IFakeMachine,
  ioOverrides: { isInteractive?: boolean; confirmationAnswer?: boolean } = {},
): ICapturedCommandIo {
  const printedLines: string[] = [];
  const errorLines: string[] = [];
  const confirmationQuestions: string[] = [];
  return {
    dependencies: fakeMachine.dependencies,
    isInteractive: ioOverrides.isInteractive ?? true,
    confirm: async (question) => {
      confirmationQuestions.push(question);
      return ioOverrides.confirmationAnswer ?? true;
    },
    print: (line) => printedLines.push(line),
    printError: (line) => errorLines.push(line),
    printedLines: printedLines,
    errorLines: errorLines,
    confirmationQuestions: confirmationQuestions,
  };
}
