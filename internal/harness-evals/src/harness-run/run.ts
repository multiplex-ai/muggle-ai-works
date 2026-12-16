/**
 * harness-run: one headless session in any harness whose driver runs them, printed as harness-neutral NDJSON events
 * (tool calls, skills opened, the final message, and how the session ended). The routing eval, which is Python,
 * reaches every harness through it.
 *
 * Usage:
 *   tsx internal/harness-evals/src/harness-run/run.ts --host <id> --prompt <text> --cwd <dir>
 *     [--model <name>] [--max-turns <n>] [--timeout-ms <ms>] [--max-tool-calls <n>] [--stop-at-skill-open]
 *
 * The session inherits this process's environment. Exits 0 whenever a session ran or was attempted, whatever its
 * outcome; 2 on a command line it cannot run.
 */

import { findHarnessDriver } from "../drivers/registry.js";
import { USAGE_ERROR_EXIT_CODE } from "./constants.js";
import { runHeadlessSession } from "./headless-session-run.js";
import { parseHeadlessRunArguments } from "./run-arguments.js";
import type { IHeadlessRunArguments } from "./types.js";

function parseArgumentsOrExit (): IHeadlessRunArguments {
  try {
    return parseHeadlessRunArguments(process.argv.slice(2));
  } catch (usageError) {
    process.stderr.write(`${usageError instanceof Error ? usageError.message : String(usageError)}\n`);
    process.exit(USAGE_ERROR_EXIT_CODE);
  }
}

async function main (): Promise<void> {
  const runArguments = parseArgumentsOrExit();
  const headlessSession = findHarnessDriver(runArguments.hostId)?.headlessSession;
  if (!headlessSession) throw new Error(`no headless driver for ${runArguments.hostId}`);
  const sessionEvents = await runHeadlessSession(headlessSession, runArguments, process.env);
  process.stdout.write(sessionEvents.map((sessionEvent) => `${JSON.stringify(sessionEvent)}\n`).join(""));
}

void main();
