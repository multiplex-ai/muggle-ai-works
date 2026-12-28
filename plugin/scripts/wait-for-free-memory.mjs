import { freemem } from 'os';

// src/memory-wait/cli.ts

// src/memory-wait/constants.ts
var DEFAULT_MIN_FREE_MEMORY_GB = 2;
var BYTES_PER_GB = 1024 ** 3;
var FREE_MEMORY_POLL_INTERVAL_MS = 15e3;
var MIN_FREE_GB_FLAG = "--min-gb";
var INVALID_MIN_FREE_GB_EXIT_CODE = 2;

// src/memory-wait/waitForFreeMemory.ts
function parseMinFreeGb(argv) {
  const flagIndex = argv.findIndex((argument) => argument === MIN_FREE_GB_FLAG || argument.startsWith(`${MIN_FREE_GB_FLAG}=`));
  if (flagIndex === -1) return DEFAULT_MIN_FREE_MEMORY_GB;
  const flagArgument = argv[flagIndex];
  const rawMinGb = flagArgument.includes("=") ? flagArgument.slice(flagArgument.indexOf("=") + 1) : argv[flagIndex + 1];
  const minGb = Number(rawMinGb);
  if (rawMinGb === void 0 || rawMinGb.trim() === "" || !Number.isFinite(minGb) || minGb <= 0) {
    throw new Error(`${MIN_FREE_GB_FLAG} needs a positive number of GB, got ${rawMinGb ?? "nothing"}`);
  }
  return minGb;
}
function formatGb(byteCount) {
  return `${(byteCount / BYTES_PER_GB).toFixed(1)} GB`;
}
async function waitForFreeMemory(options) {
  let readingCount = 1;
  let freeBytes = options.readFreeBytes();
  while (freeBytes < options.minFreeBytes) {
    await options.sleep(options.pollIntervalMs);
    readingCount += 1;
    freeBytes = options.readFreeBytes();
  }
  return { freeBytes, readingCount };
}
function freeMemoryReadyLine(outcome2, minFreeGb2) {
  return `free memory ${formatGb(outcome2.freeBytes)} >= ${minFreeGb2} GB: restart the stopped work now`;
}

// src/memory-wait/cli.ts
var minFreeGb;
try {
  minFreeGb = parseMinFreeGb(process.argv.slice(2));
} catch (parseError) {
  process.stderr.write(`${parseError.message}
`);
  process.exit(INVALID_MIN_FREE_GB_EXIT_CODE);
}
var outcome = await waitForFreeMemory({
  minFreeBytes: minFreeGb * BYTES_PER_GB,
  pollIntervalMs: FREE_MEMORY_POLL_INTERVAL_MS,
  readFreeBytes: freemem,
  sleep: (durationMs) => new Promise((resolveSleep) => setTimeout(resolveSleep, durationMs))
});
process.stdout.write(`${freeMemoryReadyLine(outcome, minFreeGb)}
`);
