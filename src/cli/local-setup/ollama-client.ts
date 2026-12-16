/**
 * Ollama on this machine, through its HTTP API and its command line. Every call goes through the
 * injected runners, and none throws: an Ollama that does not answer reads as absent.
 */

import path from "node:path";

import { isSameLocalModel } from "../../../packages/mcps/src/index.js";

import {
  NANOSECONDS_PER_SECOND,
  OLLAMA_EXECUTABLE,
  OLLAMA_GENERATE_PATH,
  OLLAMA_LOAD_KEEP_ALIVE,
  OLLAMA_LOAD_TIMEOUT_MS,
  OLLAMA_QUICK_CALL_TIMEOUT_MS,
  OLLAMA_RUNNING_PATH,
  OLLAMA_SERVER_URL,
  OLLAMA_SHOW_PATH,
  OLLAMA_TAGS_PATH,
  OLLAMA_VERSION_PATH,
  OLLAMA_WINDOWS_INSTALL_SEGMENTS,
  SPEED_CHECK_PROMPT,
  SPEED_CHECK_TOKEN_COUNT,
} from "./local-setup-constants.js";
import type {
  ILocalSetupDependencies,
  IOllamaGenerateBody,
  IOllamaListedModel,
  IOllamaRunningBody,
  IOllamaShowBody,
  IOllamaTagsBody,
  IOllamaVersionBody,
} from "./local-setup-types.js";

async function requestOllamaJson(
  dependencies: ILocalSetupDependencies,
  apiPath: string,
  requestBody: unknown,
  timeoutMs: number,
): Promise<unknown> {
  try {
    const response = await dependencies.fetchEndpoint(`${OLLAMA_SERVER_URL}${apiPath}`, {
      method: requestBody === undefined ? "GET" : "POST",
      headers: requestBody === undefined ? {} : { "Content-Type": "application/json" },
      body: requestBody === undefined ? undefined : JSON.stringify(requestBody),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The version of the Ollama answering on this machine.
 * @returns E.g. `0.40.21`, or undefined when nothing answers.
 */
export async function readOllamaVersion(dependencies: ILocalSetupDependencies): Promise<string | undefined> {
  const versionBody = (await requestOllamaJson(dependencies, OLLAMA_VERSION_PATH, undefined, OLLAMA_QUICK_CALL_TIMEOUT_MS)) as
    | IOllamaVersionBody
    | undefined;
  return typeof versionBody?.version === "string" ? versionBody.version : undefined;
}

/**
 * The models Ollama has pulled.
 * @returns Empty when Ollama does not answer.
 *
 * Output shape: `[{ name: "qwen3.8:27b", sizeBytes: 17179869184 }]`
 */
export async function listOllamaModels(dependencies: ILocalSetupDependencies): Promise<IOllamaListedModel[]> {
  const tagsBody = (await requestOllamaJson(dependencies, OLLAMA_TAGS_PATH, undefined, OLLAMA_QUICK_CALL_TIMEOUT_MS)) as
    | IOllamaTagsBody
    | undefined;
  return (tagsBody?.models ?? [])
    .filter((listedModel) => typeof listedModel?.name === "string")
    .map((listedModel) => ({
      name: listedModel.name as string,
      sizeBytes: typeof listedModel.size === "number" ? listedModel.size : 0,
    }));
}

/**
 * Find a model among those pulled, counting Ollama's implicit `:latest` tag.
 * @param listedModels - What Ollama lists.
 * @param model - The model to find.
 */
export function findListedModel(listedModels: IOllamaListedModel[], model: string): IOllamaListedModel | undefined {
  return listedModels.find((listedModel) => isSameLocalModel(listedModel.name, model));
}

/**
 * The context length a tag pins with `PARAMETER num_ctx`.
 * @returns Undefined when the tag pins none or Ollama does not answer.
 */
export async function readPinnedContextLength(
  dependencies: ILocalSetupDependencies,
  modelTag: string,
): Promise<number | undefined> {
  const showBody = (await requestOllamaJson(dependencies, OLLAMA_SHOW_PATH, { model: modelTag }, OLLAMA_QUICK_CALL_TIMEOUT_MS)) as
    | IOllamaShowBody
    | undefined;
  const parameters = typeof showBody?.parameters === "string" ? showBody.parameters : "";
  const pinnedContext = /^\s*num_ctx\s+(\d+)\s*$/m.exec(parameters)?.[1];
  return pinnedContext === undefined ? undefined : Number(pinnedContext);
}

/**
 * Load a model into memory, as its first request would.
 * @returns True when Ollama loaded it.
 */
export async function loadOllamaModel(dependencies: ILocalSetupDependencies, modelTag: string): Promise<boolean> {
  const loadBody = await requestOllamaJson(
    dependencies,
    OLLAMA_GENERATE_PATH,
    { model: modelTag, keep_alive: OLLAMA_LOAD_KEEP_ALIVE, stream: false },
    OLLAMA_LOAD_TIMEOUT_MS,
  );
  return loadBody !== undefined;
}

/**
 * Generate a fixed number of tokens and read Ollama's own timing for them, which leaves out loading
 * the model and reading the prompt.
 * @returns Tokens per second, or undefined when Ollama does not answer or reports no timing.
 */
export async function measureTokensPerSecond(
  dependencies: ILocalSetupDependencies,
  modelTag: string,
): Promise<number | undefined> {
  const generateBody = (await requestOllamaJson(
    dependencies,
    OLLAMA_GENERATE_PATH,
    {
      model: modelTag,
      prompt: SPEED_CHECK_PROMPT,
      stream: false,
      keep_alive: OLLAMA_LOAD_KEEP_ALIVE,
      options: { num_predict: SPEED_CHECK_TOKEN_COUNT },
    },
    OLLAMA_LOAD_TIMEOUT_MS,
  )) as IOllamaGenerateBody | undefined;
  const generatedTokenCount = generateBody?.eval_count;
  const generationNanoseconds = generateBody?.eval_duration;
  if (
    typeof generatedTokenCount !== "number" ||
    typeof generationNanoseconds !== "number" ||
    generatedTokenCount <= 0 ||
    generationNanoseconds <= 0
  ) {
    return undefined;
  }
  return generatedTokenCount / (generationNanoseconds / NANOSECONDS_PER_SECOND);
}

/**
 * Unload a model, so the next load applies its new context setting.
 */
export async function unloadOllamaModel(dependencies: ILocalSetupDependencies, modelTag: string): Promise<void> {
  await requestOllamaJson(dependencies, OLLAMA_GENERATE_PATH, { model: modelTag, keep_alive: 0, stream: false }, OLLAMA_QUICK_CALL_TIMEOUT_MS);
}

/**
 * The share of a loaded model held in GPU memory, as `ollama ps` reports it.
 * @returns 0 to 1, or undefined when the model is not loaded.
 */
export async function readGpuShare(dependencies: ILocalSetupDependencies, modelTag: string): Promise<number | undefined> {
  const runningBody = (await requestOllamaJson(dependencies, OLLAMA_RUNNING_PATH, undefined, OLLAMA_QUICK_CALL_TIMEOUT_MS)) as
    | IOllamaRunningBody
    | undefined;
  const loadedModel = (runningBody?.models ?? []).find((runningModel) =>
    [runningModel?.name, runningModel?.model].some(
      (runningName) => typeof runningName === "string" && isSameLocalModel(runningName, modelTag),
    ),
  );
  if (!loadedModel || typeof loadedModel.size !== "number" || loadedModel.size <= 0) {
    return undefined;
  }
  const gpuBytes = typeof loadedModel.size_vram === "number" ? loadedModel.size_vram : 0;
  return Math.min(gpuBytes / loadedModel.size, 1);
}

/**
 * The Ollama executable to run: on Windows the installer's own path once it exists, since a fresh
 * install is not on this process's PATH yet; elsewhere the one on the PATH.
 */
export function resolveOllamaExecutable(dependencies: ILocalSetupDependencies): string {
  const localAppData = dependencies.hostFacts.env.LOCALAPPDATA;
  if (dependencies.hostFacts.platform === "win32" && localAppData) {
    const installedExecutable = path.join(localAppData, ...OLLAMA_WINDOWS_INSTALL_SEGMENTS);
    if (dependencies.isPathPresent(installedExecutable)) {
      return installedExecutable;
    }
  }
  return OLLAMA_EXECUTABLE;
}

/**
 * Whether the Ollama command line runs on this machine.
 */
export async function isOllamaInstalled(dependencies: ILocalSetupDependencies): Promise<boolean> {
  const versionRun = await dependencies.runCommand({
    command: resolveOllamaExecutable(dependencies),
    args: ["--version"],
    timeoutMs: OLLAMA_QUICK_CALL_TIMEOUT_MS,
  });
  return versionRun.exitCode === 0;
}
