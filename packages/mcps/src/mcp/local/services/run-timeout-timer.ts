import { type IRunTimeoutTimer, RunTimeoutTimerStateEnum } from "./run-timeout-timer-types.js";

/**
 * Start a run's time limit. It calls `onTimeout` once the run has counted `timeoutMs`; time spent paused does not
 * count, so a run can pause and resume any number of times.
 *
 * @param params.timeoutMs - The run's time limit.
 * @param params.onTimeout - Called once when the limit is reached.
 */
export function startRunTimeoutTimer(params: { timeoutMs: number; onTimeout: () => void }): IRunTimeoutTimer {
  let timerState = RunTimeoutTimerStateEnum.Counting;
  let remainingMs = params.timeoutMs;
  let countingSinceMs = Date.now();
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  let pauseLimitTimer: ReturnType<typeof setTimeout> | undefined;

  const startCounting = (): void => {
    timerState = RunTimeoutTimerStateEnum.Counting;
    countingSinceMs = Date.now();
    timeoutTimer = setTimeout(() => {
      timerState = RunTimeoutTimerStateEnum.Stopped;
      remainingMs = 0;
      params.onTimeout();
    }, remainingMs);
  };

  const readRemainingMs = (): number =>
    timerState === RunTimeoutTimerStateEnum.Counting
      ? Math.max(0, remainingMs - (Date.now() - countingSinceMs))
      : remainingMs;

  const resume = (): void => {
    if (timerState !== RunTimeoutTimerStateEnum.Paused) return;
    clearTimeout(pauseLimitTimer);
    startCounting();
  };

  startCounting();

  return {
    pause: (longestPauseMs: number) => {
      if (timerState !== RunTimeoutTimerStateEnum.Counting) return;
      clearTimeout(timeoutTimer);
      remainingMs = readRemainingMs();
      timerState = RunTimeoutTimerStateEnum.Paused;
      // A Studio that never reports the wait's end must not hold the run open forever.
      pauseLimitTimer = setTimeout(resume, longestPauseMs);
    },
    resume: resume,
    clear: () => {
      clearTimeout(timeoutTimer);
      clearTimeout(pauseLimitTimer);
      remainingMs = readRemainingMs();
      timerState = RunTimeoutTimerStateEnum.Stopped;
    },
    readRemainingMs: readRemainingMs,
    readState: () => timerState,
  };
}
