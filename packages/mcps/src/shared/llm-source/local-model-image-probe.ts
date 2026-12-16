/**
 * Send a local model one small image before it is trusted with Studio's steps, which all carry a
 * screenshot: a model that lists fine but rejects images fails every run.
 */

import {
  LOCAL_MODEL_CHAT_COMPLETIONS_PATH,
  LOCAL_MODEL_IMAGE_PROBE_MAX_TOKENS,
  LOCAL_MODEL_IMAGE_PROBE_PNG_DATA_URL,
  LOCAL_MODEL_IMAGE_PROBE_PROMPT,
  LOCAL_MODEL_IMAGE_PROBE_TIMEOUT_MS,
} from "./llm-source-constants.js";
import type {
  ILocalModelCheckTarget,
  ILocalModelImageProbeReport,
  IOpenAiChatCompletionBody,
  LocalModelEndpointFetcher,
} from "./local-model-readiness-types.js";

function buildChatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}${LOCAL_MODEL_CHAT_COMPLETIONS_PATH}`;
}

function readEndpointMessage(responseBody: IOpenAiChatCompletionBody | undefined): string | undefined {
  const endpointError = responseBody?.error;
  if (typeof endpointError === "string") {
    return endpointError;
  }
  return typeof endpointError?.message === "string" ? endpointError.message : undefined;
}

/**
 * Ask the model what color a small image is. Never throws: a failed request comes back as not accepted.
 * @param target - Endpoint, model, and optional key.
 * @param fetchCompletion - Request function; defaults to `fetch`.
 */
export async function probeLocalModelImage(
  target: ILocalModelCheckTarget,
  fetchCompletion: LocalModelEndpointFetcher = fetch,
): Promise<ILocalModelImageProbeReport> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (target.apiKey) {
    headers.Authorization = `Bearer ${target.apiKey}`;
  }
  const requestBody = {
    model: target.model,
    max_tokens: LOCAL_MODEL_IMAGE_PROBE_MAX_TOKENS,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: LOCAL_MODEL_IMAGE_PROBE_PROMPT },
          { type: "image_url", image_url: { url: LOCAL_MODEL_IMAGE_PROBE_PNG_DATA_URL } },
        ],
      },
    ],
  };

  let response: Response;
  try {
    response = await fetchCompletion(buildChatCompletionsUrl(target.baseUrl), {
      method: "POST",
      headers: headers,
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(LOCAL_MODEL_IMAGE_PROBE_TIMEOUT_MS),
    });
  } catch {
    return { isImageAccepted: false };
  }

  let responseBody: IOpenAiChatCompletionBody | undefined;
  try {
    responseBody = (await response.json()) as IOpenAiChatCompletionBody;
  } catch {
    responseBody = undefined;
  }
  return {
    isImageAccepted: response.ok && Array.isArray(responseBody?.choices),
    httpStatus: response.status,
    endpointMessage: readEndpointMessage(responseBody),
  };
}

/**
 * The refusal shown when the model does not take an image.
 * @param report - What the probe found.
 * @param target - The endpoint and model probed.
 * @returns The refusal, or undefined when the image was accepted.
 *
 * Output shape: `qwen3:8b at http://localhost:11434/v1 did not accept an image (400: model does not support images). Studio sends a screenshot with every step, so it needs a vision model.`
 */
export function describeLocalModelImageRefusal(
  report: ILocalModelImageProbeReport,
  target: ILocalModelCheckTarget,
): string | undefined {
  if (report.isImageAccepted) {
    return undefined;
  }
  const answerParts = [report.httpStatus, report.endpointMessage].filter((answerPart) => answerPart !== undefined);
  const answer = answerParts.length > 0 ? answerParts.join(": ") : "no answer";
  return `${target.model} at ${target.baseUrl} did not accept an image (${answer}). Studio sends a screenshot with every step, so it needs a vision model.`;
}
