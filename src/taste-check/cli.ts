/**
 * Command-line entry of the artifact check, bundled as `plugin/scripts/taste-check.mjs`:
 *
 *   taste-check.mjs check <request file>   a turn end's check, handed over by the Stop companion
 *   taste-check.mjs quiet                  a background check of quiet artifacts; the hook payload on stdin
 *   taste-check.mjs gate                   Codex's turn-end gate; prints the Stop hook output
 *   taste-check.mjs touch                  a file tool's touch; prints the PostToolUse hook output
 *
 * The session-start hook imports the bundle for its rule instead, so nothing runs on import.
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

import { resolveHookHost } from "../guardrails/hookHost.js";
import { normalizeHookInput } from "../guardrails/hookInput.js";
import type { HookInput } from "../guardrails/types.js";
import { answerCodexTurnEnd } from "./check-gate.js";
import { takeTasteCheckRequest, writeTasteCheckTurnEndOutcome } from "./check-ledger-store.js";
import { createDefaultTasteCheckDeps } from "./check-deps.js";
import { runTasteCheck } from "./check-run.js";
import { answerTasteArtifactTouch } from "./first-touch.js";
import { renderArtifactTasteNotes } from "./session-rule.js";
import { TasteCheckCommand, TasteCheckTrigger } from "./types.js";

function parsePayload(payloadText: string): HookInput & { source?: string } {
  try {
    return normalizeHookInput(JSON.parse(payloadText)) as HookInput & { source?: string };
  } catch {
    return {};
  }
}

function readStdinPayload(): HookInput {
  try {
    return parsePayload(fs.readFileSync(0, "utf-8"));
  } catch {
    return {};
  }
}

/**
 * The session-start hook's artifact taste notes for its payload.
 * @param payloadText - The SessionStart payload.
 * @returns The notes; empty when they cannot be built.
 */
export function renderSessionStartTasteNotes(payloadText: string): string {
  try {
    const payload = parsePayload(payloadText);
    const deps = createDefaultTasteCheckDeps();
    return renderArtifactTasteNotes({
      dataDir: deps.dataDir,
      ...(payload.session_id === undefined ? {} : { sessionId: payload.session_id }),
      ...(payload.source === undefined ? {} : { source: payload.source }),
      ...(payload.cwd === undefined ? {} : { cwd: payload.cwd }),
      host: resolveHookHost(),
      resolveProjectId: deps.resolveProjectId,
    });
  } catch {
    return "";
  }
}

function runCommand(command: string | undefined, commandArgs: string[]): string {
  const host = resolveHookHost();
  switch (command) {
    case TasteCheckCommand.Check: {
      const requestPath = commandArgs[0];
      const request = requestPath ? takeTasteCheckRequest(requestPath) : undefined;
      if (!requestPath || !request) return "";
      const outcome = runTasteCheck(request, createDefaultTasteCheckDeps());
      writeTasteCheckTurnEndOutcome(requestPath, { isHolding: outcome.isHolding, holdText: outcome.holdText });
      return "";
    }
    case TasteCheckCommand.Quiet: {
      const input = readStdinPayload();
      runTasteCheck(
        {
          sessionId: input.session_id ?? "unknown",
          trigger: TasteCheckTrigger.QuietPeriod,
          ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
          ...(input.transcript_path === undefined ? {} : { transcriptPath: input.transcript_path }),
          host: host,
        },
        createDefaultTasteCheckDeps(),
      );
      return "";
    }
    case TasteCheckCommand.Gate:
      return answerCodexTurnEnd(readStdinPayload(), createDefaultTasteCheckDeps(), host);
    case TasteCheckCommand.Touch:
      return answerTasteArtifactTouch(readStdinPayload(), createDefaultTasteCheckDeps(), host);
    default:
      return "";
  }
}

function isEntryPoint(): boolean {
  const invokedPath = process.argv[1];
  if (!invokedPath) return false;
  const comparable = (filePath: string): string => (process.platform === "win32" ? filePath.toLowerCase() : filePath);
  return comparable(path.resolve(invokedPath)) === comparable(fileURLToPath(import.meta.url));
}

if (isEntryPoint()) {
  const [command, ...commandArgs] = process.argv.slice(2);
  const isHookAnswer = command === TasteCheckCommand.Gate || command === TasteCheckCommand.Touch;
  try {
    const hookOutput = runCommand(command, commandArgs);
    if (isHookAnswer) process.stdout.write(hookOutput || "{}");
  } catch {
    // A hook never fails the host's tool call or turn end.
    if (isHookAnswer) process.stdout.write("{}");
  }
}
