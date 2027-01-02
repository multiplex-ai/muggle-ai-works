import { basename } from "path";
import { SESSION_ID_PATTERN } from "../constants.js";
import { maskSecretsInJsonLine, maskSecretsInText } from "../masking/mask-secrets.js";
import { HarnessKind, type CollectedSession, type NeutralSession } from "../types.js";
import { readClaudeCodeSession } from "./claude-code-reader.js";
import { readCodexSession } from "./codex-reader.js";
import { parseJsonl } from "./jsonl.js";


function maskSession(session: NeutralSession): NeutralSession {
  return {
    header: { ...session.header, title: maskSecretsInText(session.header.title) },
    turns: session.turns.map((turn) => ({ ...turn, text: maskSecretsInText(turn.text) })),
  };
}

/**
 * Reads one harness session file's text into the neutral form and its native lines, with every secret masked, so
 * nothing unmasked reaches the collector's sealing step.
 */
export function readHarnessSession(harness: HarnessKind, filePath: string, fileText: string): CollectedSession {
  const entries = parseJsonl(fileText);
  const fallbackSessionId = basename(filePath).match(SESSION_ID_PATTERN)?.[0] ?? basename(filePath);
  const session = harness === HarnessKind.ClaudeCode
    ? readClaudeCodeSession(entries, fallbackSessionId)
    : readCodexSession(entries, fallbackSessionId);
  return {
    session: maskSession(session),
    nativeLines: entries.map((entry) => maskSecretsInJsonLine(entry.line)),
  };
}
