import { beforeAll, describe, expect, it } from "vitest";
import {
  HOT_PATH_SLOT_CAPS,
  MAX_TOTAL_HOOK_COMMANDS,
  NOOP_FIRING_TIMING_BATCHES,
  NOOP_FIRING_TIMING_RUNS,
  NOOP_FORBIDDEN_PROGRAMS,
  NOOP_INJECTED_DELAY_SECONDS,
  NOOP_MEASUREMENT_TIMEOUT_MS,
  STOP_NOOP_GATE_READ_CEILING,
} from "./constants.js";
import {
  commandsForSlot,
  createSpawnShimDirectory,
  describeFiringBatches,
  distinctGroupCommands,
  gateScriptsReadOnNoop,
  loadHooksManifest,
  manifestWithCommandDelay,
  measureSlotFootprint,
  noopFiringOverheadBudgetMs,
  platformFamilyOf,
  timeFiringBatches,
  timeNoopFiringPair,
} from "./footprint.js";
import { HookEvent, HookShellOstype, type FiringBatch, type HooksManifest, type HookSlotCap } from "./types.js";

// Hooks run on every tool call, prompt and turn end in every open session, so their cost is paid
// thousands of times a day on the user's machine. These caps turn the runtime-footprint design
// into a CI gate: counts are exec counts, not wall time, so they are deterministic on any runner.
const manifest = loadHooksManifest();
const slotLabel = (cap: HookSlotCap): string => `${cap.slot.event}${cap.slot.toolName ? `[${cap.slot.toolName}]` : ""}`;

function expectAtRatchet(actual: number, ceiling: number, what: string): void {
  expect(actual, `${what} rose above its ceiling ${ceiling}; keep it at or below the ceiling`).toBeLessThanOrEqual(ceiling);
  expect(actual, `${what} dropped to ${actual}; lower its ceiling in footprint/constants.ts to lock the gain in`).toBe(ceiling);
}

describe("hook manifest caps", () => {
  it("total hook commands stay at the ratchet ceiling", () => {
    expectAtRatchet(distinctGroupCommands(manifest).length, MAX_TOTAL_HOOK_COMMANDS, "total hook commands");
  });

  it.each(HOT_PATH_SLOT_CAPS.map((cap) => [slotLabel(cap), cap] as const))(
    "%s launches no more commands than its ceiling on an irrelevant event",
    (label, cap) => {
      expectAtRatchet(commandsForSlot(manifest, cap.slot, cap.noopPayload).length, cap.maxCommands, `${label} command count`);
    },
  );
});

describe("hook no-op path caps", () => {
  let shimDirectory: string;
  beforeAll(() => {
    shimDirectory = createSpawnShimDirectory();
  });

  it.each(HOT_PATH_SLOT_CAPS.map((cap) => [slotLabel(cap), cap] as const))(
    "%s spawns nothing heavy and stays at its spawn ceiling when the event is irrelevant",
    (label, cap) => {
      const footprint = measureSlotFootprint(manifest, cap, shimDirectory);
      expect(footprint.unshimmedPrograms, `${label} ran programs the harness cannot count; add them to SHIMMED_PROGRAMS`).toEqual([]);
      const heavy = footprint.spawnedPrograms.filter((program) => NOOP_FORBIDDEN_PROGRAMS.includes(program));
      expect(heavy, `${label} started ${heavy.join(", ")} on the no-op path`).toEqual([]);
      expectAtRatchet(
        footprint.spawnedPrograms.length,
        cap.maxNoopSpawns,
        `${label} no-op spawns (${footprint.spawnedPrograms.join(" ")})`,
      );
    },
    // The counts are load-independent but the run is not: 46 serial spawns took 40s on a
    // contended Windows box, past the suite's default ceiling.
    NOOP_MEASUREMENT_TIMEOUT_MS,
  );

  it(
    "Stop reads only the gates that could fire on a turn end with nothing owed, at its ceiling",
    () => {
      const stopCap = HOT_PATH_SLOT_CAPS.find((cap) => cap.slot.event === HookEvent.Stop);
      if (!stopCap) throw new Error("HOT_PATH_SLOT_CAPS has no Stop slot");
      const gatesRead = gateScriptsReadOnNoop(manifest, stopCap);
      expectAtRatchet(gatesRead.length, STOP_NOOP_GATE_READ_CEILING, `Stop no-op gate reads (${gatesRead.join(" ")})`);
    },
    NOOP_MEASUREMENT_TIMEOUT_MS,
  );
});

// Claude Code runs hook commands through Git Bash on Windows, where a process start is the whole cost of an
// irrelevant event, and through /bin/sh elsewhere. Both shells are stood in here, so either runner pins both.
describe("hook launches by shell", () => {
  let shimDirectory: string;
  beforeAll(() => {
    shimDirectory = createSpawnShimDirectory();
  });

  it.each(HOT_PATH_SLOT_CAPS.map((cap) => [slotLabel(cap), cap] as const))(
    "%s runs every script inside Git Bash's own shell, starting no bash, at the same spawn ceiling",
    (label, cap) => {
      const footprint = measureSlotFootprint(manifest, cap, shimDirectory, HookShellOstype.GitBash);
      expect(footprint.ownLaunchCount, `${label} started a bash of its own inside Git Bash`).toBe(0);
      expectAtRatchet(
        footprint.spawnedPrograms.length,
        cap.maxNoopSpawns,
        `${label} no-op spawns inside Git Bash (${footprint.spawnedPrograms.join(" ")})`,
      );
    },
    NOOP_MEASUREMENT_TIMEOUT_MS,
  );

  it.each(HOT_PATH_SLOT_CAPS.map((cap) => [slotLabel(cap), cap] as const))(
    "%s hands every script a bash of its own in any other shell",
    (label, cap) => {
      const footprint = measureSlotFootprint(manifest, cap, shimDirectory, HookShellOstype.Linux);
      expect(footprint.ownLaunchCount, `${label} commands that started their own bash`).toBe(footprint.commandCount);
    },
    NOOP_MEASUREMENT_TIMEOUT_MS,
  );
});

// Spawn counts are the deterministic cap; this is the felt one. A synchronous hook holds the prompt the user just
// typed, so its work above the process starts it makes is held to a budget on every OS. Each hook firing is paired
// with a calibration firing of the same launches and forks, so a runner's process-start cost cancels out.
const noopFiringOverheadBudget = noopFiringOverheadBudgetMs(platformFamilyOf(process.platform));

function timeNoopFiringBatches(label: string, hooksManifest: HooksManifest, cap: HookSlotCap): FiringBatch[] {
  const batches = timeFiringBatches(
    () => timeNoopFiringPair(hooksManifest, cap),
    NOOP_FIRING_TIMING_RUNS,
    NOOP_FIRING_TIMING_BATCHES,
    noopFiringOverheadBudget,
  );
  // CI keeps these lines, so every run records the medians the budget is set from.
  console.log(`${label} no-op firing on ${process.platform}, budget ${noopFiringOverheadBudget}ms\n${describeFiringBatches(batches)}`);
  return batches;
}

describe("hook no-op path wall time", () => {
  it.each(HOT_PATH_SLOT_CAPS.map((cap) => [slotLabel(cap), cap] as const))(
    `%s answers an irrelevant event within ${noopFiringOverheadBudget}ms above its calibration`,
    (label, cap) => {
      const batches = timeNoopFiringBatches(label, manifest, cap);
      expect(
        batches.at(-1)?.overheadMedianMs,
        `${label} median no-op overhead in every batch\n${describeFiringBatches(batches)}`,
      ).toBeLessThanOrEqual(noopFiringOverheadBudget);
    },
    NOOP_MEASUREMENT_TIMEOUT_MS,
  );

  it(
    `fails a Stop hook whose no-op path sleeps ${NOOP_INJECTED_DELAY_SECONDS}s`,
    () => {
      const stopCap = HOT_PATH_SLOT_CAPS.find((cap) => cap.slot.event === HookEvent.Stop);
      if (!stopCap) throw new Error("HOT_PATH_SLOT_CAPS has no Stop slot");
      const delayedManifest = manifestWithCommandDelay(manifest, HookEvent.Stop, NOOP_INJECTED_DELAY_SECONDS);
      const batches = timeNoopFiringBatches("Stop with an injected delay", delayedManifest, stopCap);
      expect(batches).toHaveLength(NOOP_FIRING_TIMING_BATCHES);
      expect(batches.at(-1)?.overheadMedianMs).toBeGreaterThan(noopFiringOverheadBudget);
    },
    NOOP_MEASUREMENT_TIMEOUT_MS,
  );
});
