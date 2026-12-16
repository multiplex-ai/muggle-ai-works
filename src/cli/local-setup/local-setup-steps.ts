/**
 * The seven steps of `muggle local setup`. Each reads whether its result is already in place, so the
 * plan can skip it, and brings it about when it is not.
 */

import {
  LlmSource,
  describeLocalModelImageRefusal,
} from "../../../packages/mcps/src/index.js";
import { findHostEntry } from "../../../packages/mcps/src/shared/hosts/host-catalog.js";
import type { IHostConfigResult } from "../../../packages/mcps/src/shared/hosts/types.js";
import { buildClaudeCodeEnv } from "../../../packages/mcps/src/shared/llm-source/claude-code-readiness.js";

import {
  CLAUDE_CODE_PROOF_PROMPT,
  CLAUDE_CODE_PROOF_TIMEOUT_MS,
  CLAUDE_CODE_REPLY_EXCERPT_LENGTH,
  DERIVED_MODEL_CONTEXT_SIZES,
  HOST_CHANGES_PENDING,
  LOCAL_MODEL_REQUEST_TIMEOUT_MS,
  LOCAL_SETUP_STEP_TITLES,
  MINIMUM_TOKENS_PER_SECOND,
  OLLAMA_CREATE_TIMEOUT_MS,
  OLLAMA_INSTALL_COMMANDS,
  OLLAMA_INSTALL_TIMEOUT_MS,
  OLLAMA_PULL_TIMEOUT_MS,
  OLLAMA_SERVER_URL,
  OLLAMA_START_POLL_INTERVAL_MS,
  OLLAMA_START_WAIT_MS,
  SIGN_IN_REASON,
  SPEED_CHECK_ATTEMPTS,
  SPEED_CHECK_TOKEN_COUNT,
} from "./local-setup-constants.js";
import {
  LocalSetupStepId,
  LocalSetupStepState,
  type ICommandOutcome,
  type ILocalSetupContext,
  type ILocalSetupStep,
  type IStepRunOutcome,
} from "./local-setup-types.js";
import { describeMachine } from "./machine-profile.js";
import {
  findListedModel,
  isOllamaInstalled,
  listOllamaModels,
  loadOllamaModel,
  measureTokensPerSecond,
  readGpuShare,
  readOllamaVersion,
  readPinnedContextLength,
  resolveOllamaExecutable,
  unloadOllamaModel,
} from "./ollama-client.js";

function succeed(detail: string): IStepRunOutcome {
  return { isSuccessful: true, detail: detail };
}

function fail(detail: string): IStepRunOutcome {
  return { isSuccessful: false, detail: detail };
}

/**
 * How an external command ended, for a failure report.
 * @returns E.g. `exit code 1: pull model manifest: file does not exist`.
 */
export function describeCommandExit(commandOutcome: ICommandOutcome): string {
  const exitPart = commandOutcome.spawnErrorCode === "ENOENT"
    ? "command not found"
    : commandOutcome.exitCode === null
      ? "timed out or was stopped"
      : `exit code ${commandOutcome.exitCode}`;
  const lastErrorLine = commandOutcome.stderr.trim().split(/\r?\n/).pop()?.trim();
  return lastErrorLine ? `${exitPart}: ${lastErrorLine}` : exitPart;
}

/**
 * A command as the user would type it.
 * @returns E.g. `brew install ollama`.
 */
export function formatCommandLine(command: string, args: readonly string[]): string {
  return [command, ...args].join(" ");
}

function describeOllamaInstall(context: ILocalSetupContext): string {
  const installCommand = OLLAMA_INSTALL_COMMANDS[context.dependencies.hostFacts.platform];
  return installCommand
    ? `Install Ollama with \`${formatCommandLine(installCommand.command, installCommand.args)}\`, then start it.`
    : "Install Ollama from https://ollama.com/download, then run this again.";
}

function describeContextSizes(): string {
  const [largestContext, ...fallbackContexts] = DERIVED_MODEL_CONTEXT_SIZES;
  return `${largestContext} tokens of context (${fallbackContexts.join(", ")} when ${largestContext} does not fit on the GPU)`;
}

async function waitForOllama(context: ILocalSetupContext): Promise<string | undefined> {
  const attemptCount = Math.ceil(OLLAMA_START_WAIT_MS / OLLAMA_START_POLL_INTERVAL_MS);
  for (let attempt = 0; attempt < attemptCount; attempt += 1) {
    const version = await readOllamaVersion(context.dependencies);
    if (version) {
      return version;
    }
    await context.dependencies.pause(OLLAMA_START_POLL_INTERVAL_MS);
  }
  return undefined;
}

/** Step 1: read the machine. The plan reads it before anything else, so the run has nothing left to do. */
const machineStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.Machine,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Machine],
  inspect: async (context) => ({ state: LocalSetupStepState.InPlace, action: describeMachine(context.machine) }),
  run: async (context) => succeed(describeMachine(context.machine)),
};

/** Step 2: Ollama installed by the platform's own path, and answering. */
const ollamaStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.Ollama,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Ollama],
  inspect: async (context) => {
    if (context.isTeamServer) {
      return { state: LocalSetupStepState.NotApplicable, action: `The team server at ${context.studioBaseUrl} serves the model.` };
    }
    const version = await readOllamaVersion(context.dependencies);
    if (version) {
      return { state: LocalSetupStepState.InPlace, action: `Ollama ${version} answers at ${OLLAMA_SERVER_URL}.` };
    }
    if (await isOllamaInstalled(context.dependencies)) {
      return { state: LocalSetupStepState.ToRun, action: "Start Ollama." };
    }
    return { state: LocalSetupStepState.ToRun, action: describeOllamaInstall(context) };
  },
  run: async (context) => {
    const dependencies = context.dependencies;
    if (!(await isOllamaInstalled(dependencies))) {
      const installCommand = OLLAMA_INSTALL_COMMANDS[dependencies.hostFacts.platform];
      if (!installCommand) {
        return fail(describeOllamaInstall(context));
      }
      const installRun = await dependencies.runCommand({
        command: installCommand.command,
        args: installCommand.args,
        timeoutMs: OLLAMA_INSTALL_TIMEOUT_MS,
        showsOutput: true,
      });
      if (installRun.exitCode !== 0) {
        const installLine = formatCommandLine(installCommand.command, installCommand.args);
        return fail(`\`${installLine}\` did not finish (${describeCommandExit(installRun)}). Install Ollama from https://ollama.com/download, then run this again.`);
      }
    }
    if (!(await readOllamaVersion(dependencies))) {
      dependencies.startDetached(resolveOllamaExecutable(dependencies), ["serve"]);
    }
    const version = await waitForOllama(context);
    return version
      ? succeed(`Ollama ${version} answers at ${OLLAMA_SERVER_URL}.`)
      : fail(`Ollama did not answer at ${OLLAMA_SERVER_URL} within ${OLLAMA_START_WAIT_MS / 1000} s. Start it with \`ollama serve\`, then run this again.`);
  },
};

async function createDerivedTag(context: ILocalSetupContext, contextSize: number): Promise<ICommandOutcome> {
  const dependencies = context.dependencies;
  const modelfilePath = dependencies.writeModelfile(`FROM ${context.choice.model}\nPARAMETER num_ctx ${contextSize}\n`);
  try {
    return await dependencies.runCommand({
      command: resolveOllamaExecutable(dependencies),
      args: ["create", context.modelTag, "-f", modelfilePath],
      timeoutMs: OLLAMA_CREATE_TIMEOUT_MS,
    });
  } finally {
    dependencies.removeModelfile(modelfilePath);
  }
}

async function pullChosenModel(context: ILocalSetupContext): Promise<IStepRunOutcome | undefined> {
  const dependencies = context.dependencies;
  const model = context.choice.model as string;
  if (findListedModel(await listOllamaModels(dependencies), model)) {
    return undefined;
  }
  const freeDiskGb = context.machine.freeDiskGb;
  const sizeOnDiskGb = context.choice.sizeOnDiskGb;
  if (freeDiskGb !== undefined && sizeOnDiskGb !== undefined && freeDiskGb < sizeOnDiskGb) {
    return fail(`${model} needs ${sizeOnDiskGb} GB and ${context.machine.modelStoreDirectory} has ${freeDiskGb} GB available. Clear some disk space, then run this again.`);
  }
  const pullRun = await dependencies.runCommand({
    command: resolveOllamaExecutable(dependencies),
    args: ["pull", model],
    timeoutMs: OLLAMA_PULL_TIMEOUT_MS,
    showsOutput: true,
  });
  return pullRun.exitCode === 0 ? undefined : fail(`\`ollama pull ${model}\` did not finish (${describeCommandExit(pullRun)}).`);
}

/** Step 3: the model pulled, and a derived tag whose context is the largest that keeps it fully on the GPU. */
const modelStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.Model,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Model],
  inspect: async (context) => {
    if (context.isTeamServer) {
      return { state: LocalSetupStepState.NotApplicable, action: `The team server at ${context.studioBaseUrl} serves ${context.modelTag}.` };
    }
    const listedModels = await listOllamaModels(context.dependencies);
    if (findListedModel(listedModels, context.modelTag)) {
      const pinnedContext = await readPinnedContextLength(context.dependencies, context.modelTag);
      if (pinnedContext !== undefined && DERIVED_MODEL_CONTEXT_SIZES.includes(pinnedContext)) {
        return { state: LocalSetupStepState.InPlace, action: `${context.modelTag} pins ${pinnedContext} tokens of context.` };
      }
    }
    const model = context.choice.model as string;
    const sizePart = context.choice.sizeOnDiskGb === undefined ? "" : ` (${context.choice.sizeOnDiskGb} GB)`;
    const pullPart = findListedModel(listedModels, model) ? `${model} is pulled` : `Pull ${model}${sizePart}`;
    return {
      state: LocalSetupStepState.ToRun,
      action: `${pullPart}; create ${context.modelTag} with ${describeContextSizes()}, then load it.`,
    };
  },
  run: async (context) => {
    const pullFailure = await pullChosenModel(context);
    if (pullFailure) {
      return pullFailure;
    }

    let gpuShare: number | undefined;
    for (const contextSize of DERIVED_MODEL_CONTEXT_SIZES) {
      const createRun = await createDerivedTag(context, contextSize);
      if (createRun.exitCode !== 0) {
        return fail(`\`ollama create ${context.modelTag}\` did not finish (${describeCommandExit(createRun)}).`);
      }
      // A model still loaded with the previous context keeps it until it is unloaded.
      await unloadOllamaModel(context.dependencies, context.modelTag);
      if (!(await loadOllamaModel(context.dependencies, context.modelTag))) {
        return fail(`Ollama could not load ${context.modelTag}. \`ollama run ${context.modelTag}\` shows why.`);
      }
      gpuShare = await readGpuShare(context.dependencies, context.modelTag);
      if (gpuShare !== undefined && gpuShare >= 1) {
        return succeed(`${context.modelTag}: ${contextSize} tokens of context, 100% on the GPU.`);
      }
    }
    const smallestContext = DERIVED_MODEL_CONTEXT_SIZES[DERIVED_MODEL_CONTEXT_SIZES.length - 1];
    const sharePart = gpuShare === undefined ? "not reported by `ollama ps`" : `${Math.floor(gpuShare * 100)}% on the GPU`;
    return fail(`${context.modelTag} does not fit fully on the GPU even with ${smallestContext} tokens of context (${sharePart}). Close what else is using the GPU, or name a smaller model with --model.`);
  },
};

function describeTokensPerSecond(tokensPerSecond: number): string {
  return `${Math.round(tokensPerSecond)} tokens a second`;
}

/**
 * Step 4: the loaded model generates fast enough for Studio and Claude Code to work with. Writes
 * nothing, so it runs every time: a GPU busy with other work slows a model that once passed.
 */
const speedStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.Speed,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Speed],
  inspect: async (context) => {
    if (context.isTeamServer) {
      return { state: LocalSetupStepState.NotApplicable, action: "Measured only for a model Ollama runs on this machine." };
    }
    return {
      state: LocalSetupStepState.ToRun,
      action: `Generate ${SPEED_CHECK_TOKEN_COUNT} tokens with ${context.modelTag} and check it reaches ${MINIMUM_TOKENS_PER_SECOND} tokens a second.`,
    };
  },
  run: async (context) => {
    let tokensPerSecond: number | undefined;
    for (let attempt = 0; attempt < SPEED_CHECK_ATTEMPTS && tokensPerSecond === undefined; attempt += 1) {
      tokensPerSecond = await measureTokensPerSecond(context.dependencies, context.modelTag);
    }
    if (tokensPerSecond === undefined) {
      return fail(`Ollama reported no generation timing for ${context.modelTag}. \`ollama run ${context.modelTag} --verbose\` prints its eval rate.`);
    }
    if (tokensPerSecond < MINIMUM_TOKENS_PER_SECOND) {
      return fail(`${context.modelTag} generates ${describeTokensPerSecond(tokensPerSecond)}; Studio and Claude Code need at least ${MINIMUM_TOKENS_PER_SECOND}. Close what else is using the GPU, or name a smaller model with --model.`);
    }
    return succeed(`${context.modelTag} generates ${describeTokensPerSecond(tokensPerSecond)} (at least ${MINIMUM_TOKENS_PER_SECOND} needed).`);
  },
};

function isHostChangePending(hostResult: IHostConfigResult): boolean {
  return HOST_CHANGES_PENDING.includes(hostResult.change);
}

function describeHostNames(hostResults: IHostConfigResult[]): string {
  return hostResults.map((hostResult) => findHostEntry(hostResult.hostId)?.displayName ?? hostResult.hostId).join(", ");
}

/** Step 5: Works registered in every detected coding agent through the existing host install, and the CLI signed in. */
const harnessStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.Harness,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Harness],
  inspect: async (context) => {
    const pendingHosts = context.dependencies.harness.previewHostInstall().filter(isHostChangePending);
    const isSignedIn = await context.dependencies.harness.isSignedIn();
    if (pendingHosts.length === 0 && isSignedIn) {
      return { state: LocalSetupStepState.InPlace, action: "Works is registered in every detected coding agent, and you are signed in." };
    }
    const actionParts = [
      pendingHosts.length > 0 ? `Register Works in ${describeHostNames(pendingHosts)}.` : "",
      isSignedIn ? "" : `Sign in to Muggle AI (\`muggle login\`): ${SIGN_IN_REASON}.`,
    ];
    return { state: LocalSetupStepState.ToRun, action: actionParts.filter(Boolean).join(" ") };
  },
  run: async (context) => {
    const harness = context.dependencies.harness;
    const hostResults = harness.installHosts();
    const hostLines = hostResults.length > 0
      ? hostResults.map((hostResult) => harness.formatHostResult(hostResult).trim()).join("; ")
      : "No coding agent detected; `muggle host list` names the supported ones";
    if (!(await harness.isSignedIn())) {
      const signIn = await harness.signIn();
      if (!signIn.isSignedIn) {
        return fail(`${hostLines}. Sign-in to Muggle AI did not finish (${signIn.failureReason ?? "no reason given"}); ${SIGN_IN_REASON}. Run \`muggle login\`, then run this again.`);
      }
    }
    return succeed(`${hostLines}. Signed in to Muggle AI.`);
  },
};

function isStudioOnTheTag(context: ILocalSetupContext): boolean {
  const status = context.dependencies.modelSource.readStatus();
  return (
    status.source === LlmSource.LocalModel &&
    status.localBaseUrl === context.studioBaseUrl &&
    status.localModel === context.modelTag &&
    status.localRequestTimeoutMs === LOCAL_MODEL_REQUEST_TIMEOUT_MS
  );
}

/** Step 6: Studio's model source set through the model-source service, after the model accepts an image. */
const studioStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.Studio,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.Studio],
  inspect: async (context) => {
    const timeoutPart = `a ${LOCAL_MODEL_REQUEST_TIMEOUT_MS / 1000}-second request timeout`;
    if (isStudioOnTheTag(context)) {
      const status = context.dependencies.modelSource.readStatus();
      return { state: LocalSetupStepState.InPlace, action: `${context.dependencies.modelSource.describeStatus(status)}, with ${timeoutPart}.` };
    }
    return {
      state: LocalSetupStepState.ToRun,
      action: `Check that ${context.modelTag} accepts an image, then set Studio's model source to it at ${context.studioBaseUrl} with ${timeoutPart}.`,
    };
  },
  run: async (context) => {
    const modelSource = context.dependencies.modelSource;
    const probeTarget = { baseUrl: context.studioBaseUrl, model: context.modelTag };
    const imageRefusal = describeLocalModelImageRefusal(await modelSource.probeImage(probeTarget), probeTarget);
    if (imageRefusal) {
      return fail(imageRefusal);
    }
    try {
      const status = await modelSource.applySelection({
        source: LlmSource.LocalModel,
        localBaseUrl: context.studioBaseUrl,
        localModel: context.modelTag,
        localRequestTimeoutMs: LOCAL_MODEL_REQUEST_TIMEOUT_MS,
      });
      return succeed(`${modelSource.describeStatus(status)}. The model accepted an image; requests time out after ${LOCAL_MODEL_REQUEST_TIMEOUT_MS / 1000} s.`);
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
  },
};

function excerptReply(reply: string): string {
  const firstLine = reply.split(/\r?\n/).find((replyLine) => replyLine.trim().length > 0)?.trim() ?? "";
  return firstLine.length > CLAUDE_CODE_REPLY_EXCERPT_LENGTH
    ? `${firstLine.slice(0, CLAUDE_CODE_REPLY_EXCERPT_LENGTH)}…`
    : firstLine;
}

/**
 * Step 7: one headless prompt through `ollama launch claude`. Claude Code's own settings are never
 * written, so only sessions started this way run on the local model.
 */
const claudeCodeStep: ILocalSetupStep = {
  stepId: LocalSetupStepId.ClaudeCode,
  title: LOCAL_SETUP_STEP_TITLES[LocalSetupStepId.ClaudeCode],
  inspect: async (context) => {
    if (context.isTeamServer) {
      return {
        state: LocalSetupStepState.NotApplicable,
        action: "Claude Code reaches a local model through `ollama launch`, which needs Ollama on this machine.",
      };
    }
    return {
      state: LocalSetupStepState.ToRun,
      action: `Ask Claude Code one question through \`ollama launch claude --model ${context.modelTag}\`. Claude Code's own settings stay unchanged.`,
    };
  },
  run: async (context) => {
    const dependencies = context.dependencies;
    const launchRun = await dependencies.runCommand({
      command: resolveOllamaExecutable(dependencies),
      args: ["launch", "claude", "--model", context.modelTag, "--", "-p", CLAUDE_CODE_PROOF_PROMPT],
      timeoutMs: CLAUDE_CODE_PROOF_TIMEOUT_MS,
      env: buildClaudeCodeEnv(dependencies.hostFacts.env),
    });
    const reply = launchRun.stdout.trim();
    if (launchRun.exitCode === 0 && reply.length > 0) {
      return succeed(`Claude Code replied through ${context.modelTag}: "${excerptReply(reply)}"`);
    }
    return fail(`No reply from Claude Code through ${context.modelTag} (${describeCommandExit(launchRun)}). Check that \`claude\` is installed and that \`ollama launch claude --model ${context.modelTag}\` opens it.`);
  },
};

/**
 * The steps in run order.
 */
export function listLocalSetupSteps(): readonly ILocalSetupStep[] {
  return [machineStep, ollamaStep, modelStep, speedStep, harnessStep, studioStep, claudeCodeStep];
}
