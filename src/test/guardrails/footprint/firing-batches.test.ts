import { describe, expect, it } from "vitest";
import {
  NOOP_CALIBRATION_PAYLOAD_READ,
  NOOP_FIRING_OVERHEAD_BUDGET_MS,
  NOOP_FIRING_TIMING_BATCHES,
  NOOP_FIRING_TIMING_RUNS,
  NOOP_INJECTED_DELAY_SECONDS,
} from "./constants.js";
import {
  calibrationScriptsFor,
  describeFiringBatches,
  manifestWithCommandDelay,
  noopFiringOverheadBudgetMs,
  platformFamilyOf,
  timeCalibrationFiring,
  timeFiringBatches,
} from "./footprint.js";
import { HookEvent, PlatformFamily, type FiringPair, type HookSlotCap, type HooksManifest } from "./types.js";

// Past the 64KB pipe buffer, so a launch that exits without reading stdin fails the harness's write every time.
const PIPE_BUFFER_OVERFLOW_BYTES = 100_000;

const WINDOWS_BUDGET_MS = NOOP_FIRING_OVERHEAD_BUDGET_MS[PlatformFamily.Windows];
const POSIX_BUDGET_MS = NOOP_FIRING_OVERHEAD_BUDGET_MS[PlatformFamily.Posix];
const WARM_UP_PAIR: FiringPair = { hookMs: 900, calibrationMs: 300 };

// Stop firings a Windows CI runner timed for an unchanged hook (over the old fixed 250ms budget), each paired with a
// calibration firing slowed by the same runner.
const SLOW_START_WINDOWS_PAIRS: FiringPair[] = [
  { hookMs: 241, calibrationMs: 181 },
  { hookMs: 249, calibrationMs: 190 },
  { hookMs: 329, calibrationMs: 262 },
  { hookMs: 433, calibrationMs: 371 },
  { hookMs: 555, calibrationMs: 492 },
];

// A macOS runner stalled for a batch: both halves of every pair slow.
const STALLED_POSIX_PAIRS: FiringPair[] = [
  { hookMs: 101, calibrationMs: 82 },
  { hookMs: 106, calibrationMs: 85 },
  { hookMs: 111, calibrationMs: 93 },
  { hookMs: 128, calibrationMs: 104 },
  { hookMs: 141, calibrationMs: 125 },
];

const HEALTHY_POSIX_PAIRS: FiringPair[] = [
  { hookMs: 22, calibrationMs: 10 },
  { hookMs: 23, calibrationMs: 11 },
  { hookMs: 24, calibrationMs: 11 },
  { hookMs: 25, calibrationMs: 12 },
  { hookMs: 27, calibrationMs: 12 },
];

function scriptedPairTimer(pairs: FiringPair[]): () => FiringPair {
  let nextIndex = 0;
  return () => pairs[nextIndex++];
}

function withHookDelay(pairs: FiringPair[], delayMs: number): FiringPair[] {
  return pairs.map((pair) => ({ hookMs: pair.hookMs + delayMs, calibrationMs: pair.calibrationMs }));
}

function timeScriptedBatches(batchPairs: FiringPair[], budgetMs: number) {
  return timeFiringBatches(
    scriptedPairTimer([WARM_UP_PAIR, ...batchPairs]),
    NOOP_FIRING_TIMING_RUNS,
    NOOP_FIRING_TIMING_BATCHES,
    budgetMs,
  );
}

function repeatedForEveryBatch(pairs: FiringPair[]): FiringPair[] {
  return Array.from({ length: NOOP_FIRING_TIMING_BATCHES }, () => pairs).flat();
}

describe("no-op firing batches above the calibration", () => {
  it("passes an unchanged Stop hook on a Windows runner whose process starts are slow", () => {
    const batches = timeScriptedBatches(SLOW_START_WINDOWS_PAIRS, WINDOWS_BUDGET_MS);
    expect(batches).toHaveLength(1);
    expect(batches[0].hookMedianMs).toBe(329);
    expect(batches[0].overheadMedianMs).toBeLessThanOrEqual(WINDOWS_BUDGET_MS);
  });

  it("fails the same Windows runner once the hook's no-op path gains a delay, in every batch", () => {
    const delayedPairs = withHookDelay(SLOW_START_WINDOWS_PAIRS, NOOP_INJECTED_DELAY_SECONDS * 1_000);
    const batches = timeScriptedBatches(repeatedForEveryBatch(delayedPairs), WINDOWS_BUDGET_MS);
    expect(batches).toHaveLength(NOOP_FIRING_TIMING_BATCHES);
    for (const batch of batches) expect(batch.overheadMedianMs).toBeGreaterThan(WINDOWS_BUDGET_MS);
  });

  it("passes a stalled runner whose hook and calibration both ran slow", () => {
    const batches = timeScriptedBatches(STALLED_POSIX_PAIRS, POSIX_BUDGET_MS);
    expect(batches.at(-1)?.overheadMedianMs).toBeLessThanOrEqual(POSIX_BUDGET_MS);
  });

  it("fails a slow hook on a healthy runner after timing every batch", () => {
    const slowHookPairs = withHookDelay(HEALTHY_POSIX_PAIRS, POSIX_BUDGET_MS * 2);
    const batches = timeScriptedBatches(repeatedForEveryBatch(slowHookPairs), POSIX_BUDGET_MS);
    expect(batches).toHaveLength(NOOP_FIRING_TIMING_BATCHES);
    expect(batches.at(-1)?.overheadMedianMs).toBeGreaterThan(POSIX_BUDGET_MS);
  });

  it("discards the warm-up pair and judges the median per-pair difference", () => {
    const batches = timeScriptedBatches(HEALTHY_POSIX_PAIRS, POSIX_BUDGET_MS);
    expect(batches).toEqual([
      { pairs: HEALTHY_POSIX_PAIRS, hookMedianMs: 24, calibrationMedianMs: 11, overheadMedianMs: 13 },
    ]);
  });

  it("describes each batch's hook, calibration and overhead medians", () => {
    const batches = timeScriptedBatches(HEALTHY_POSIX_PAIRS, POSIX_BUDGET_MS);
    expect(describeFiringBatches(batches)).toBe(
      "batch 1: hook 24ms, calibration 11ms, overhead 13ms (hook/calibration pairs: 22/10, 23/11, 24/11, 25/12, 27/12)",
    );
  });
});

describe("calibration firing shape", () => {
  it("gives each launch its share of the slot's spawns, the first launches taking the remainder", () => {
    const scripts = calibrationScriptsFor(2, 3);
    expect(scripts).toHaveLength(2);
    expect(scripts.map((script) => script.match(/\$\(exec true\)/g)?.length ?? 0)).toEqual([4, 2]);
  });

  it("launches nothing for a slot with no commands", () => {
    expect(calibrationScriptsFor(0, 0)).toEqual([]);
  });

  it("reads the payload first and starts a second bash off Git Bash, as hook-entry.sh does", () => {
    expect(calibrationScriptsFor(1, 0)).toEqual([
      `case \${OSTYPE:-} in msys* | cygwin*) ${NOOP_CALIBRATION_PAYLOAD_READ} ;; *) exec bash -c '${NOOP_CALIBRATION_PAYLOAD_READ}' ;; esac`,
    ]);
  });

  it("takes a payload larger than a pipe buffer without the write failing", () => {
    const stopCap: HookSlotCap = {
      slot: { event: HookEvent.Stop },
      maxCommands: 2,
      maxNoopSpawns: 2,
      noopPayload: { session_id: "calibration-pipe", padding: "x".repeat(PIPE_BUFFER_OVERFLOW_BYTES) },
    };
    const manifest: HooksManifest = {
      hooks: { [HookEvent.Stop]: [{ hooks: [{ type: "command", command: "one" }, { type: "command", command: "two" }] }] },
    };
    expect(timeCalibrationFiring(manifest, stopCap)).toBeGreaterThan(0);
  });
});

describe("overhead budget", () => {
  it("reads one budget per OS family", () => {
    expect(noopFiringOverheadBudgetMs(platformFamilyOf("win32"))).toBe(WINDOWS_BUDGET_MS);
    expect(noopFiringOverheadBudgetMs(platformFamilyOf("darwin"))).toBe(POSIX_BUDGET_MS);
    expect(noopFiringOverheadBudgetMs(platformFamilyOf("linux"))).toBe(POSIX_BUDGET_MS);
  });

  it("injects a delay larger than every budget", () => {
    for (const budgetMs of Object.values(NOOP_FIRING_OVERHEAD_BUDGET_MS)) {
      expect(NOOP_INJECTED_DELAY_SECONDS * 1_000).toBeGreaterThan(budgetMs);
    }
  });
});

describe("command delay injection", () => {
  const manifest: HooksManifest = {
    hooks: {
      [HookEvent.Stop]: [{ hooks: [{ type: "command", command: "run-stop" }] }],
      [HookEvent.UserPromptSubmit]: [{ hooks: [{ type: "command", command: "run-prompt" }] }],
    },
  };

  it("prefixes every command of the event with a sleep and leaves the others alone", () => {
    const delayed = manifestWithCommandDelay(manifest, HookEvent.Stop, 0.5);
    expect(delayed.hooks[HookEvent.Stop][0].hooks[0].command).toBe("sleep 0.5; run-stop");
    expect(delayed.hooks[HookEvent.UserPromptSubmit][0].hooks[0].command).toBe("run-prompt");
    expect(manifest.hooks[HookEvent.Stop][0].hooks[0].command).toBe("run-stop");
  });
});
