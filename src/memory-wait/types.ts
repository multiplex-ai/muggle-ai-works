/** How `waitForFreeMemory` reads memory and passes time; the CLI passes `os.freemem` and a timer, tests a script. */
export interface FreeMemoryWaitOptions {
  minFreeBytes: number;
  pollIntervalMs: number;
  readFreeBytes: () => number;
  sleep: (durationMs: number) => Promise<void>;
}

/** The reading that ended the wait, and how many readings it took. */
export interface FreeMemoryWaitOutcome {
  freeBytes: number;
  readingCount: number;
}
