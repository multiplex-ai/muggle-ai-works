/**
 * The headless small-model call that reads a batch of turns for choices.
 */

import { spawnSync } from "child_process";
import { CAPTURE_MODEL, CAPTURE_OUTPUT_SCHEMA, CAPTURE_SYSTEM_PROMPT } from "./constants.js";
import type { ChoiceExtractionRequest, ModelCommandRunner } from "./types.js";

const runModelCommand: ModelCommandRunner = (executable, args, options) =>
  spawnSync(executable, args, { ...options, windowsHide: true });

// The result envelope carries the schema-checked answer in `structured_output`.
function choicesOfEnvelope(stdout: string): unknown[] | undefined {
  try {
    const envelope = JSON.parse(stdout) as { is_error?: unknown; structured_output?: { choices?: unknown } };
    const choices = envelope.structured_output?.choices;
    return envelope.is_error !== true && Array.isArray(choices) ? choices : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Ask the model for the choices in a batch, with no tools, customizations or saved session.
 * @returns The raw choices, or undefined when the call failed or timed out.
 */
export function extractChoicesWithClaude(
  request: ChoiceExtractionRequest,
  runCommand: ModelCommandRunner = runModelCommand,
): unknown[] | undefined {
  const outcome = runCommand(
    "claude",
    [
      "-p",
      "--model",
      CAPTURE_MODEL,
      "--safe-mode",
      "--no-session-persistence",
      "--tools",
      "",
      "--strict-mcp-config",
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(CAPTURE_OUTPUT_SCHEMA),
      "--system-prompt",
      CAPTURE_SYSTEM_PROMPT,
    ],
    {
      cwd: request.runDir,
      input: JSON.stringify({
        turns: request.turns.map((turn, turnIndex) => ({ turnIndex: turnIndex, said: turn.said, context: turn.context })),
      }),
      encoding: "utf-8",
      timeout: request.timeoutMs,
    },
  );
  if (outcome.error || outcome.status !== 0) return undefined;
  return choicesOfEnvelope(outcome.stdout);
}
