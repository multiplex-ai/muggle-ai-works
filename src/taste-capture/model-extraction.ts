/**
 * The headless small-model call capture's steps ask their questions with.
 */

import { spawnSync } from "child_process";
import { CAPTURE_MODEL, CAPTURE_OUTPUT_SCHEMA, CAPTURE_SYSTEM_PROMPT, MODEL_CALL_MAX_OUTPUT_BYTES } from "./constants.js";
import {
  buildClassificationInput,
  buildClassificationOutputSchema,
  buildClassificationSystemPrompt,
} from "./custom-discipline-classification.js";
import type { ChoiceExtractionRequest, ModelCommandRunner, SmallModelQuery } from "./types.js";

const runModelCommand: ModelCommandRunner = (executable, args, options) =>
  spawnSync(executable, args, { ...options, windowsHide: true });

function parseModelEnvelope(envelopeText: string): Record<string, unknown> | undefined {
  try {
    const envelope: unknown = JSON.parse(envelopeText);
    return envelope !== null && typeof envelope === "object" && !Array.isArray(envelope) ? (envelope as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The JSON envelopes a `claude -p` call printed, newest first: the whole output when it is one envelope, as JSON output
 * is, else each streamed line from the last.
 * @param stdout - The call's standard output.
 * @returns The envelopes, each a parsed JSON object.
 */
export function listModelEnvelopes(stdout: string): Record<string, unknown>[] {
  const wholeEnvelope = parseModelEnvelope(stdout);
  if (wholeEnvelope) return [wholeEnvelope];
  return stdout
    .split("\n")
    .reverse()
    .map(parseModelEnvelope)
    .filter((envelope): envelope is Record<string, unknown> => envelope !== undefined);
}

// The result envelope carries the schema-checked answer in `structured_output`; with streamed input it is the last line
// of its kind.
function answerOfEnvelope(stdout: string, answerKey: string): unknown[] | undefined {
  for (const envelope of listModelEnvelopes(stdout)) {
    const answer = (envelope.structured_output as Record<string, unknown> | undefined)?.[answerKey];
    if (envelope.is_error !== true && Array.isArray(answer)) return answer;
  }
  return undefined;
}

// Images reach the model only as content blocks of a streamed user message.
function buildStreamedInput(query: SmallModelQuery): string {
  const contentBlocks = [
    { type: "text", text: JSON.stringify(query.input) },
    ...(query.images ?? []).map((image) => ({
      type: "image",
      source: { type: "base64", media_type: image.mediaType, data: image.base64Data },
    })),
  ];
  return `${JSON.stringify({ type: "user", message: { role: "user", content: contentBlocks } })}\n`;
}

/**
 * Ask the small model, with no tools, customizations or saved session.
 * @returns The raw answer list, or undefined when the call failed or timed out.
 */
export function askSmallModel(query: SmallModelQuery, runCommand: ModelCommandRunner = runModelCommand): unknown[] | undefined {
  const hasImages = (query.images ?? []).length > 0;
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
      // The CLI takes streamed input only with streamed output, and streams output in print mode only when verbose.
      ...(hasImages ? ["--input-format", "stream-json", "--output-format", "stream-json", "--verbose"] : ["--output-format", "json"]),
      "--json-schema",
      JSON.stringify(query.outputSchema),
      "--system-prompt",
      query.systemPrompt,
    ],
    {
      cwd: query.runDir,
      input: hasImages ? buildStreamedInput(query) : JSON.stringify(query.input),
      encoding: "utf-8",
      timeout: query.timeoutMs,
      maxBuffer: MODEL_CALL_MAX_OUTPUT_BYTES,
    },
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
