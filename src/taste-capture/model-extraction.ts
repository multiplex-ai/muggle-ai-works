/**
 * The headless small-model call capture's steps ask their questions with.
 */

import { spawnSync } from "child_process";
import { CAPTURE_MODEL, CAPTURE_OUTPUT_SCHEMA, CAPTURE_SYSTEM_PROMPT } from "./constants.js";
import {
  buildClassificationInput,
  buildClassificationOutputSchema,
  buildClassificationSystemPrompt,
} from "./custom-discipline-classification.js";
import type { ChoiceExtractionRequest, ModelCommandRunner, SmallModelQuery } from "./types.js";

const runModelCommand: ModelCommandRunner = (executable, args, options) =>
  spawnSync(executable, args, { ...options, windowsHide: true });

// The result envelope carries the schema-checked answer in `structured_output`.
function answerOfEnvelope(stdout: string, answerKey: string): unknown[] | undefined {
  try {
    const envelope = JSON.parse(stdout) as { is_error?: unknown; structured_output?: Record<string, unknown> };
    const answer = envelope.structured_output?.[answerKey];
    return envelope.is_error !== true && Array.isArray(answer) ? answer : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Ask the small model, with no tools, customizations or saved session.
 * @returns The raw answer list, or undefined when the call failed or timed out.
 */
export function askSmallModel(query: SmallModelQuery, runCommand: ModelCommandRunner = runModelCommand): unknown[] | undefined {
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
      JSON.stringify(query.outputSchema),
      "--system-prompt",
      query.systemPrompt,
    ],
    { cwd: query.runDir, input: JSON.stringify(query.input), encoding: "utf-8", timeout: query.timeoutMs },
  );
  if (outcome.error || outcome.status !== 0) return undefined;
  return answerOfEnvelope(outcome.stdout, query.answerKey);
}

/**
 * Ask the model for the choices in a batch of chat turns.
 * @returns The raw choices, or undefined when the call failed or timed out.
 */
export function extractChoicesWithClaude(
  request: ChoiceExtractionRequest,
  runCommand: ModelCommandRunner = runModelCommand,
): unknown[] | undefined {
  const customDisciplines = request.customDisciplines ?? [];
  return askSmallModel(
    {
      systemPrompt: buildClassificationSystemPrompt(CAPTURE_SYSTEM_PROMPT, customDisciplines),
      outputSchema: buildClassificationOutputSchema(CAPTURE_OUTPUT_SCHEMA, "choices", customDisciplines),
      answerKey: "choices",
      input: buildClassificationInput(
        { turns: request.turns.map((turn, turnIndex) => ({ turnIndex: turnIndex, said: turn.said, context: turn.context })) },
        customDisciplines,
      ),
      runDir: request.runDir,
      timeoutMs: request.timeoutMs,
    },
    runCommand,
  );
}
