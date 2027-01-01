import { readFileSync } from "fs";
import { PrWatchVerdictCommand } from "./types.js";
import { runPrWatchVerdictCommand } from "./verdictCommand.js";
import { resolveWatchPreferences } from "./watchPreferences.js";

// The slot's last_seen.json arrives on stdin rather than by path: under Git Bash a slot path is POSIX, which
// Windows node cannot open. An absent file is fed as empty input and reads as an entry with nothing recorded.
function readLastSeenFromStdin(): string {
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}

const commandLine = process.argv.slice(2);
// `ticket-answers` reads its slot's file itself, so a run from a terminal must not wait on stdin.
const lastSeenJson = commandLine[0] === PrWatchVerdictCommand.TicketAnswers ? "" : readLastSeenFromStdin();
const outcome = runPrWatchVerdictCommand(commandLine, lastSeenJson, () => resolveWatchPreferences());
process.stderr.write(outcome.stderr);
process.stdout.write(outcome.stdout);
process.exitCode = outcome.exitCode;
