import { DEFAULT_MIN_FREE_MEMORY_GB } from "../../memory-wait/constants.js";
import { formatGb } from "../../memory-wait/waitForFreeMemory.js";
import { MIN_FREE_MEMORY_BYTES_FOR_RESTART } from "./constants.js";

/** Why a restart or wake must wait for memory, or undefined when at least 2 GB is free. */
export function memoryShortfallOf(freeMemoryBytes: number): string | undefined {
  if (freeMemoryBytes >= MIN_FREE_MEMORY_BYTES_FOR_RESTART) return undefined;
  return `free memory ${formatGb(freeMemoryBytes)} below ${DEFAULT_MIN_FREE_MEMORY_GB} GB`;
}