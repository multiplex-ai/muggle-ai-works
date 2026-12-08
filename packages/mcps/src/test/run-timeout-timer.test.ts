/** Tests for a run's time limit that stops counting while the run waits for the person at the computer. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startRunTimeoutTimer } from "../mcp/local/services/run-timeout-timer.js";
import { RunTimeoutTimerStateEnum } from "../mcp/local/services/run-timeout-timer-types.js";

const ONE_MINUTE_MS = 60_000;
const RUN_LIMIT_MS = 3 * ONE_MINUTE_MS;
const LONGEST_PAUSE_MS = 10 * ONE_MINUTE_MS;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("startRunTimeoutTimer", () => {
  it("fires once the run has counted its whole limit", () => {
    const onTimeout = vi.fn();
    const runTimeoutTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });

    vi.advanceTimersByTime(RUN_LIMIT_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(runTimeoutTimer.readState()).toBe(RunTimeoutTimerStateEnum.Stopped);
  });

  it("does not count a 2-minute wait inside a 3-minute limit, but counts the time before and after it", () => {
    const onTimeout = vi.fn();
    const runTimeoutTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });

    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.pause(LONGEST_PAUSE_MS);
    expect(runTimeoutTimer.readRemainingMs()).toBe(2 * ONE_MINUTE_MS);

    vi.advanceTimersByTime(2 * ONE_MINUTE_MS);
    expect(onTimeout).not.toHaveBeenCalled();
    expect(runTimeoutTimer.readRemainingMs()).toBe(2 * ONE_MINUTE_MS);
    runTimeoutTimer.resume();

    vi.advanceTimersByTime(2 * ONE_MINUTE_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("leaves out every wait of a run with two handovers", () => {
    const onTimeout = vi.fn();
    const runTimeoutTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });

    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.pause(LONGEST_PAUSE_MS);
    vi.advanceTimersByTime(4 * ONE_MINUTE_MS);
    runTimeoutTimer.resume();
    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.pause(LONGEST_PAUSE_MS);
    vi.advanceTimersByTime(5 * ONE_MINUTE_MS);
    runTimeoutTimer.resume();

    expect(runTimeoutTimer.readRemainingMs()).toBe(ONE_MINUTE_MS);
    vi.advanceTimersByTime(ONE_MINUTE_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("counts again on its own once a pause outlasts its longest wait", () => {
    const onTimeout = vi.fn();
    const runTimeoutTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });

    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.pause(LONGEST_PAUSE_MS);
    vi.advanceTimersByTime(LONGEST_PAUSE_MS);

    expect(runTimeoutTimer.readState()).toBe(RunTimeoutTimerStateEnum.Counting);
    vi.advanceTimersByTime(2 * ONE_MINUTE_MS);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it("ignores a second pause and a resume while counting", () => {
    const onTimeout = vi.fn();
    const runTimeoutTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });

    runTimeoutTimer.resume();
    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.pause(LONGEST_PAUSE_MS);
    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.pause(LONGEST_PAUSE_MS);
    vi.advanceTimersByTime(ONE_MINUTE_MS);
    runTimeoutTimer.resume();

    expect(runTimeoutTimer.readRemainingMs()).toBe(2 * ONE_MINUTE_MS);
  });

  it("never fires once cleared, paused or not", () => {
    const onTimeout = vi.fn();
    const countingTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });
    const pausedTimer = startRunTimeoutTimer({ timeoutMs: RUN_LIMIT_MS, onTimeout: onTimeout });
    pausedTimer.pause(ONE_MINUTE_MS);

    countingTimer.clear();
    pausedTimer.clear();
    pausedTimer.resume();
    vi.advanceTimersByTime(LONGEST_PAUSE_MS);

    expect(onTimeout).not.toHaveBeenCalled();
    expect(countingTimer.readState()).toBe(RunTimeoutTimerStateEnum.Stopped);
    expect(pausedTimer.readState()).toBe(RunTimeoutTimerStateEnum.Stopped);
  });
});
