import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import { BYTES_PER_GB, DEFAULT_MIN_FREE_MEMORY_GB, FREE_MEMORY_POLL_INTERVAL_MS } from "../../memory-wait/constants.js";
import { freeMemoryReadyLine, parseMinFreeGb, waitForFreeMemory } from "../../memory-wait/waitForFreeMemory.js";
import { reapedWorkBlockReason, waitForFreeMemoryCommand } from "../../guardrails/reapedWork.js";
import { ReapedWorkAction } from "../../guardrails/types.js";

const SOURCE_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PLUGIN_SCRIPTS = fileURLToPath(new URL("../../../plugin/scripts", import.meta.url));
const NEVER_BLOCK_PATH = fileURLToPath(new URL("../../../plugin/skills/_shared/never-block.md", import.meta.url));
const CONSTANTS_FILE = join(SOURCE_ROOT, "memory-wait", "constants.ts");

function scriptedReadings(readingsInGb: number[]): { readFreeBytes: () => number; sleeps: number[]; sleep: (durationMs: number) => Promise<void> } {
  const sleeps: number[] = [];
  let readingIndex = 0;
  return {
    readFreeBytes: () => readingsInGb[Math.min(readingIndex++, readingsInGb.length - 1)] * BYTES_PER_GB,
    sleeps: sleeps,
    sleep: async (durationMs) => {
      sleeps.push(durationMs);
    },
  };
}

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "test" ? [] : sourceFilesUnder(entryPath);
    return entry.name.endsWith(".ts") ? [entryPath] : [];
  });
}

describe("waitForFreeMemory", () => {
  it("returns on the first reading when free memory is already at the minimum", async () => {
    const readings = scriptedReadings([2.5]);
    const outcome = await waitForFreeMemory({ minFreeBytes: 2 * BYTES_PER_GB, pollIntervalMs: FREE_MEMORY_POLL_INTERVAL_MS, ...readings });
    expect(outcome.readingCount).toBe(1);
    expect(readings.sleeps).toEqual([]);
  });

  it("waits one poll interval per reading below the minimum", async () => {
    const readings = scriptedReadings([0.8, 1.9, 2]);
    const outcome = await waitForFreeMemory({ minFreeBytes: 2 * BYTES_PER_GB, pollIntervalMs: FREE_MEMORY_POLL_INTERVAL_MS, ...readings });
    expect(outcome).toEqual({ freeBytes: 2 * BYTES_PER_GB, readingCount: 3 });
    expect(readings.sleeps).toEqual([15_000, 15_000]);
  });

  it("prints one line naming the reading and the minimum", () => {
    expect(freeMemoryReadyLine({ freeBytes: 2.5 * BYTES_PER_GB, readingCount: 1 }, 2)).toBe(
      "free memory 2.5 GB >= 2 GB: restart the stopped work now",
    );
  });
});

describe("parseMinFreeGb", () => {
  it("defaults to 2 GB", () => {
    expect(parseMinFreeGb([])).toBe(2);
  });

  it.each([
    [["--min-gb", "4"], 4],
    [["--min-gb=1.5"], 1.5],
  ])("reads %j", (argv, minGb) => {
    expect(parseMinFreeGb(argv)).toBe(minGb);
  });

  it.each([[["--min-gb"]], [["--min-gb", "zero"]], [["--min-gb=-1"]]])("rejects %j", (argv) => {
    expect(() => parseMinFreeGb(argv)).toThrow(/positive number/);
  });
});

describe("the 2 GB restart threshold has one source", () => {
  it("is 2 GB in memory-wait/constants.ts", () => {
    expect(DEFAULT_MIN_FREE_MEMORY_GB).toBe(2);
  });

  it("is what the gate's helper command and its block text state", () => {
    expect(waitForFreeMemoryCommand("/plugin/scripts")).toContain(`--min-gb ${DEFAULT_MIN_FREE_MEMORY_GB}`);
    const decision = { action: ReapedWorkAction.Block, blockCount: 1, unrestartedNotices: [{ taskId: "t1", killedWorkLabel: "x" }] };
    expect(reapedWorkBlockReason(decision, 0, "wait")).toContain(`below ${DEFAULT_MIN_FREE_MEMORY_GB} GB`);
  });

  it("is declared nowhere else in the source", () => {
    const declaringFiles = sourceFilesUnder(SOURCE_ROOT).filter((sourceFile) =>
      /MIN_FREE_MEMORY_GB\s*=|freemem\(\)\s*[<>]=?\s*\d|\d+\s*\*\s*BYTES_PER_GB/.test(readFileSync(sourceFile, "utf-8")),
    );
    expect(declaringFiles).toEqual([CONSTANTS_FILE]);
  });

  it("reaches both shipped bundles from the same constant", () => {
    for (const bundle of ["guardrails.mjs", "wait-for-free-memory.mjs"]) {
      const bundleText = readFileSync(join(PLUGIN_SCRIPTS, bundle), "utf-8");
      expect(bundleText.match(/var DEFAULT_MIN_FREE_MEMORY_GB = (\d+(?:\.\d+)?);/g), bundle).toEqual([
        `var DEFAULT_MIN_FREE_MEMORY_GB = ${DEFAULT_MIN_FREE_MEMORY_GB};`,
      ]);
    }
  });

  it("matches the 2 GB the never-block rule states", () => {
    expect(readFileSync(NEVER_BLOCK_PATH, "utf-8")).toContain(`back at ${DEFAULT_MIN_FREE_MEMORY_GB} GB`);
  });
});
