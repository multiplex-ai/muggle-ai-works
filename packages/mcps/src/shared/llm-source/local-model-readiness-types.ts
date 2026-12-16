/**
 * Type definitions for checking a local model endpoint before it is saved as the LLM source.
 */

/** Whether an OpenAI-compatible endpoint answers and serves the model the user named. */
export enum LocalModelReadiness {
  /** The endpoint answered and lists the model. */
  Reachable = "reachable",
  /** Nothing answered at the endpoint, or it did not answer in time. */
  Unreachable = "unreachable",
  /** The endpoint answered, but does not list the model. */
  ModelMissing = "model-missing",
  /** The endpoint answered with an error status or a body that is not a model list. */
  EndpointError = "endpoint-error",
}

/**
 * Outcome of asking an endpoint which models it serves.
 *
 * Output shape: `{ readiness: "model-missing", servedModels: ["llava:latest"], httpStatus: 200 }`
 */
export interface ILocalModelReadinessReport {
  /** What the check found. */
  readiness: LocalModelReadiness;
  /** Model ids the endpoint lists; empty when it listed none or never answered. */
  servedModels: string[];
  /** Status the endpoint answered with; absent when nothing answered. */
  httpStatus?: number;
}

/**
 * The endpoint and model to check.
 */
export interface ILocalModelCheckTarget {
  /** OpenAI-compatible endpoint URL, e.g. `http://localhost:11434/v1`. */
  baseUrl: string;
  /** Model id the user named. */
  model: string;
  /** Key the endpoint needs, sent as a Bearer token. */
  apiKey?: string;
}

/** Request options the endpoint check sends: its headers and timeout signal. */
export type LocalModelListRequest = NonNullable<Parameters<typeof fetch>[1]>;

/** Sends one request to the endpoint; `fetch` in production, a stub in tests. */
export type LocalModelEndpointFetcher = (url: string, init: LocalModelListRequest) => Promise<Response>;

/** Requests the endpoint's model list; `fetch` in production, a stub in tests. */
export type LocalModelListFetcher = LocalModelEndpointFetcher;

/**
 * Outcome of sending the model one small image.
 *
 * Output shape: `{ isImageAccepted: false, httpStatus: 400, endpointMessage: "model does not support images" }`
 */
export interface ILocalModelImageProbeReport {
  /** True when the endpoint answered the image request with a completion. */
  isImageAccepted: boolean;
  /** Status the endpoint answered with; absent when nothing answered. */
  httpStatus?: number;
  /** The endpoint's own error text, when it gave one. */
  endpointMessage?: string;
}

/** The fields read from an OpenAI-compatible chat completion or error body. */
export interface IOpenAiChatCompletionBody {
  /** One entry per completion; present on success. */
  choices?: unknown[];
  /** Present on failure. */
  error?: { message?: unknown } | string;
}

/** The fields read from an OpenAI-compatible `GET /models` body. */
export interface IOpenAiModelListBody {
  /** One entry per served model. */
  data?: Array<{ id?: unknown }>;
}
