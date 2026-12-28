import { freemem } from "os";
import { BYTES_PER_GB, FREE_MEMORY_POLL_INTERVAL_MS, INVALID_MIN_FREE_GB_EXIT_CODE } from "./constants.js";
import { freeMemoryReadyLine, parseMinFreeGb, waitForFreeMemory } from "./waitForFreeMemory.js";

// `wait-for-free-memory.mjs [--min-gb <n>]`: run as a hidden background command after the low-memory reaper stopped
// work, so its exit is the session's cue to restart that work. It starts no child process, so nothing opens a window.
let minFreeGb: number;
try {
  minFreeGb = parseMinFreeGb(process.argv.slice(2));
} catch (parseError) {
  process.stderr.write(`${(parseError as Error).message}\n`);
  process.exit(INVALID_MIN_FREE_GB_EXIT_CODE);
}

const outcome = await waitForFreeMemory({
  minFreeBytes: minFreeGb * BYTES_PER_GB,
  pollIntervalMs: FREE_MEMORY_POLL_INTERVAL_MS,
  readFreeBytes: freemem,
  sleep: (durationMs) => new Promise((resolveSleep) => setTimeout(resolveSleep, durationMs)),
});
process.stdout.write(`${freeMemoryReadyLine(outcome, minFreeGb)}\n`);
