/** Whether a run's time limit is counting. */
export enum RunTimeoutTimerStateEnum {
  /** The run's time counts toward its limit. */
  Counting = "counting",
  /** The run waits for the person at the computer; its time does not count. */
  Paused = "paused",
  /** The limit was reached or the timer was cleared; it never fires again. */
  Stopped = "stopped",
}

/** A run's time limit that stops counting while the run waits for the person at the computer. */
export interface IRunTimeoutTimer {
  /** Stop counting; past `longestPauseMs` the timer counts again on its own. A paused or stopped timer ignores it. */
  pause: (longestPauseMs: number) => void;
  /** Count again with the time that was left when it paused. A timer that is not paused ignores it. */
  resume: () => void;
  /** Stop the timer for good. */
  clear: () => void;
  /** The run time left before the limit, in ms. */
  readRemainingMs: () => number;
  /** Whether the timer counts, waits or is stopped. */
  readState: () => RunTimeoutTimerStateEnum;
}
