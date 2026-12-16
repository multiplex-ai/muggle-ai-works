/**
 * Constants for choosing who supplies the model behind local Studio runs.
 */

import { LlmEnvName } from "../llm-env-types.js";
import { LlmSource, type ILlmSourceOption } from "./llm-source-types.js";

/** `llmEnv` names the LLM-source choice writes; any other entry is the user's own tuning. */
export const LLM_SOURCE_OWNED_ENV_NAMES: readonly string[] = [
  LlmEnvName.Provider,
  LlmEnvName.BaseUrl,
  LlmEnvName.ApiKey,
  LlmEnvName.Model,
];

/**
 * File in the Muggle data directory holding the user's model API key. Kept apart from
 * `preferences.json`, which agents read routinely and the session-start context summarizes.
 */
export const LLM_CREDENTIALS_FILE_NAME = "llm-credentials.json";

/** Owner read/write only, matching Muggle's own sign-in credential file. */
export const LLM_CREDENTIALS_FILE_MODE = 0o600;

/** Short name of the LLM-source question. */
export const LLM_SOURCE_HEADER = "LLM source";

/** Question text for the LLM-source choice. */
export const LLM_SOURCE_PROMPT = "Who should supply the model for tests Studio runs on this computer?";

/** Which runs the choice applies to. */
export const LLM_SOURCE_SCOPE_NOTE = "Applies to runs on this computer. Cloud runs always use Muggle AI credit.";

/** Sources offered, in presentation order. The first is the default for a new user. */
export const LLM_SOURCE_OPTIONS: readonly ILlmSourceOption[] = [
  {
    source: LlmSource.MuggleCredit,
    label: "Muggle AI credit",
    description: "Muggle's designated models, billed to your Muggle AI credit. No setup.",
  },
  {
    source: LlmSource.AnthropicApiKey,
    label: "My own Anthropic API key",
    description: "Muggle's designated models on your key. Anthropic bills you; no Muggle AI credit is used.",
  },
  {
    source: LlmSource.LocalModel,
    label: "A local or self-hosted model",
    description:
      "Any OpenAI-compatible endpoint serving a vision model (Ollama, LM Studio, vLLM). Model calls go only to your endpoint, so with a local server they stay on this computer. No Muggle AI credit is used.",
  },
  {
    source: LlmSource.ClaudeCode,
    label: "Your Claude Code",
    description:
      "Muggle's designated models through your installed, signed-in Claude Code. Your Claude plan's limits apply; no Muggle AI credit is used. Uses more tokens than the other sources.",
  },
];

/** Shown once after Claude Code is saved as the source; no overhead figure is quoted because none is measured. */
export const CLAUDE_CODE_TOKEN_NOTE =
  "Each model call starts a fresh Claude Code process, and Claude Code's prompt caching is not tuned for Muggle's prompts, so runs use more of your plan than on the other sources.";

/** Executable name of Claude Code, resolved on the PATH the same way Studio resolves it. */
export const CLAUDE_CODE_EXECUTABLE = "claude";

/** Arguments of the installed-version check. */
export const CLAUDE_CODE_VERSION_ARGS: readonly string[] = ["--version"];

/** Arguments of the sign-in check; Claude Code itself reports whether it is signed in, as JSON. */
export const CLAUDE_CODE_AUTH_STATUS_ARGS: readonly string[] = ["auth", "status"];

/** Upper bound for each check, matching Studio's own pre-run check. */
export const CLAUDE_CODE_CHECK_TIMEOUT_MS = 30000;

/** Spawn error code when no `claude` executable is on the PATH. */
export const CLAUDE_CODE_EXECUTABLE_NOT_FOUND_CODE = "ENOENT";

/**
 * Variables a Claude Code session sets for the processes it launches. `muggle` often runs inside
 * one, and a `claude` child that inherits them treats itself as part of that session.
 */
export const CLAUDE_CODE_SESSION_LINK_ENV_VARS: readonly string[] = [
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_BRIDGE_SESSION_ID",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_AGENT",
  "CLAUDE_CODE_SSE_PORT",
  "CLAUDE_PID",
];

/** Endpoint offered when a local model is configured for the first time — Ollama's default. */
export const DEFAULT_LOCAL_LLM_BASE_URL = "http://localhost:11434/v1";

/** How many trailing characters of a stored key are shown. */
export const MASKED_API_KEY_VISIBLE_CHARS = 4;

/** Prefix shown in place of the hidden part of a key. */
export const MASKED_API_KEY_PREFIX = "…";

/** Path the OpenAI-compatible API lists its served models at, relative to the endpoint URL. */
export const LOCAL_MODEL_LIST_PATH = "/models";

/** Upper bound for the endpoint check before a local model is saved. */
export const LOCAL_MODEL_CHECK_TIMEOUT_MS = 5000;

/** Tag Ollama adds to a model pulled without one; `qwen2.5vl` is served as `qwen2.5vl:latest`. */
export const OLLAMA_IMPLICIT_MODEL_TAG = ":latest";

/** Port Ollama listens on by default; a URL on it gets Ollama's commands in a refusal. */
export const OLLAMA_DEFAULT_PORT = "11434";

/** HTTP statuses that mean the endpoint wants an API key. */
export const LOCAL_MODEL_AUTH_REQUIRED_STATUSES: readonly number[] = [401, 403];

/** Path of the OpenAI-compatible chat endpoint, relative to the endpoint URL. */
export const LOCAL_MODEL_CHAT_COMPLETIONS_PATH = "/chat/completions";

/** Upper bound for the image probe; generous, since the first request may load the model into memory. */
export const LOCAL_MODEL_IMAGE_PROBE_TIMEOUT_MS = 300000;

/** Reply length cap for the image probe: the probe needs an answer, not a description. */
export const LOCAL_MODEL_IMAGE_PROBE_MAX_TOKENS = 64;

/** Question sent with the probe image. */
export const LOCAL_MODEL_IMAGE_PROBE_PROMPT = "What color is this image? Answer in one word.";

/** A 32x32 solid red PNG: large enough for vision encoders that refuse a 1x1 image. */
export const LOCAL_MODEL_IMAGE_PROBE_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR42mO4IyJCU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAJ3LED19/LmKAAAAAElFTkSuQmCC";
