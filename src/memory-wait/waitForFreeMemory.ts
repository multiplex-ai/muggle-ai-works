import { BYTES_PER_GB, DEFAULT_MIN_FREE_MEMORY_GB, MIN_FREE_GB_FLAG } from "./constants.js";
import type { FreeMemoryWaitOptions, FreeMemoryWaitOutcome } from "./types.js";

/**
 * The minimum free memory, in GB, that `argv` names with `--min-gb <n>` or `--min-gb=<n>`; the default when absent.
 *
 * @throws Error when the flag carries no positive number.
 */
export function parseMinFreeGb(argv: string[]): number {
  const flagIndex = argv.findIndex((argument) => argument === MIN_FREE_GB_FLAG || argument.startsWith(`${MIN_FREE_GB_FLAG}=`));
  if (flagIndex === -1) return DEFAULT_MIN_FREE_MEMORY_GB;
  const flagArgument = argv[flagIndex];
  const rawMinGb = flagArgument.includes("=") ? flagArgument.slice(flagArgument.indexOf("=") + 1) : argv[flagIndex + 1];
  const minGb = Number(rawMinGb);
  if (rawMinGb === undefined || rawMinGb.trim() === "" || !Number.isFinite(minGb) || minGb <= 0) {
    throw new Error(`${MIN_FREE_GB_FLAG} needs a positive number of GB, got ${rawMinGb ?? "nothing"}`);
  }
  return minGb;
}

/** A byte count as GB with one decimal: `2.4 GB`. */
export function formatGb(byteCount: number): string {
  return `${(byteCount / BYTES_PER_GB).toFixed(1)} GB`;
}

/**
 * Resolves once a free-memory reading reaches `minFreeBytes`, reading first and then once per interval.
 *
 * Output shape: `{ freeBytes: 2684354560, readingCount: 3 }`.
 */
export async function waitForFreeMemory(options: FreeMemoryWaitOptions): Promise<FreeMemoryWaitOutcome> {
  let readingCount = 1;
  let freeBytes = options.readFreeBytes();
  while (freeBytes < options.minFreeBytes) {
    await options.sleep(options.pollIntervalMs);
    readingCount += 1;
    freeBytes = options.readFreeBytes();
  }
  return { freeBytes: freeBytes, readingCount: readingCount };
}

/** The one line the helper prints when the wait ends. */
export function freeMemoryReadyLine(outcome: FreeMemoryWaitOutcome, minFreeGb: number): string {
  return `free memory ${formatGb(outcome.freeBytes)} >= ${minFreeGb} GB: restart the stopped work now`;
}
