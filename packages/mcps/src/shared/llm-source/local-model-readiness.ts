/**
 * Ask a local model endpoint whether it answers and serves the named model, before the endpoint is
 * saved as the LLM source — so a dead server or an unpulled model is refused at the choice, not at
 * the first run.
 */

import {
  LOCAL_MODEL_AUTH_REQUIRED_STATUSES,
  LOCAL_MODEL_CHECK_TIMEOUT_MS,
  LOCAL_MODEL_LIST_PATH,
  OLLAMA_DEFAULT_PORT,
  OLLAMA_IMPLICIT_MODEL_TAG,
} from "./llm-source-constants.js";
import {
  LocalModelReadiness,
  type ILocalModelCheckTarget,
  type ILocalModelReadinessReport,
  type IOpenAiModelListBody,
  type LocalModelListFetcher,
} from "./local-model-readiness-types.js";

function buildModelListUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${LOCAL_MODEL_LIST_PATH}`;
}

function readServedModelIds(responseBody: unknown): string[] | undefined {
  const listedModels = (responseBody as IOpenAiModelListBody | null)?.data;
  if (!Array.isArray(listedModels)) {
    return undefined;
  }
  return listedModels.map((listedModel) => listedModel?.id).filter((id): id is string => typeof id === "string");
}

/**
 * Whether a served model id is the model the user named, counting Ollama's implicit `:latest` tag.
 * @param servedModelId - An id the endpoint lists.
 * @param requestedModel - The model the user named.
 */
export function isSameLocalModel(servedModelId: string, requestedModel: string): boolean {
  return (
    servedModelId === requestedModel ||
    servedModelId === `${requestedModel}${OLLAMA_IMPLICIT_MODEL_TAG}` ||
    `${servedModelId}${OLLAMA_IMPLICIT_MODEL_TAG}` === requestedModel
  );
}

/**
 * Ask the endpoint for its model list. Never throws: a failed request comes back as `Unreachable`.
 * @param target - Endpoint, model, and optional key.
 * @param fetchModelList - Request function; defaults to `fetch`.
 */
export async function checkLocalModelReadiness(
  target: ILocalModelCheckTarget,
  fetchModelList: LocalModelListFetcher = fetch,
): Promise<ILocalModelReadinessReport> {
  const headers: Record<string, string> = target.apiKey ? { Authorization: `Bearer ${target.apiKey}` } : {};
  let response: Response;
  try {
    response = await fetchModelList(buildModelListUrl(target.baseUrl), {
      headers: headers,
      signal: AbortSignal.timeout(LOCAL_MODEL_CHECK_TIMEOUT_MS),
    });
  } catch {
    return { readiness: LocalModelReadiness.Unreachable, servedModels: [] };
  }

  if (!response.ok) {
    return { readiness: LocalModelReadiness.EndpointError, servedModels: [], httpStatus: response.status };
  }

  let servedModels: string[] | undefined;
  try {
    servedModels = readServedModelIds(await response.json());
  } catch {
    servedModels = undefined;
  }
  if (!servedModels) {
    return { readiness: LocalModelReadiness.EndpointError, servedModels: [], httpStatus: response.status };
  }

  const isModelServed = servedModels.some((servedModelId) => isSameLocalModel(servedModelId, target.model));
  return {
    readiness: isModelServed ? LocalModelReadiness.Reachable : LocalModelReadiness.ModelMissing,
    servedModels: servedModels,
    httpStatus: response.status,
  };
}

function isOllamaUrl(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).port === OLLAMA_DEFAULT_PORT;
  } catch {
    return false;
  }
}

/**
 * The refusal shown when a local endpoint is not ready, naming what to start or pull.
 * @param report - What the check found.
 * @param target - The endpoint and model checked.
 * @returns The refusal, or undefined when the endpoint is ready.
 *
 * Output shape: `http://localhost:11434/v1 does not serve qwen2.5vl. Pull it (Ollama: \`ollama pull qwen2.5vl\`), then choose this source again. Served: llava:latest.`
 */
export function describeLocalModelRefusal(
  report: ILocalModelReadinessReport,
  target: ILocalModelCheckTarget,
): string | undefined {
  const isOllama = isOllamaUrl(target.baseUrl);
  switch (report.readiness) {
    case LocalModelReadiness.Reachable:
      return undefined;
    case LocalModelReadiness.Unreachable: {
      const startHint = isOllama ? " (Ollama: `ollama serve`)" : "";
      return `Nothing answers at ${target.baseUrl}. Start the server${startHint}, then choose this source again.`;
    }
    case LocalModelReadiness.ModelMissing: {
      const pullHint = isOllama ? ` (Ollama: \`ollama pull ${target.model}\`)` : "";
      const servedList = report.servedModels.length > 0 ? report.servedModels.join(", ") : "none";
      return `${target.baseUrl} does not serve ${target.model}. Pull it${pullHint}, then choose this source again. Served: ${servedList}.`;
    }
    case LocalModelReadiness.EndpointError: {
      const answeredWith = report.httpStatus === undefined ? "no model list" : String(report.httpStatus);
      const keyHint = LOCAL_MODEL_AUTH_REQUIRED_STATUSES.includes(report.httpStatus ?? 0)
        ? " The endpoint wants an API key: run `muggle llm-source` in a terminal and enter it at the hidden prompt."
        : "";
      return `${buildModelListUrl(target.baseUrl)} answered ${answeredWith}, not a model list.${keyHint}`;
    }
  }
}
