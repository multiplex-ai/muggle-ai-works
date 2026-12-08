/** Where a run's handover to the person at the computer stands, as Studio prints it on stdout. */
export enum UserHandoverStateEnum {
  /** Studio handed the browser to the person and waits for them. */
  Waiting = "waiting",
  /** The wait is over; the outcome says how. */
  Ended = "ended",
}

/** How a handover to the person at the computer ended. */
export enum UserHandoverOutcomeEnum {
  /** The person clicked Resume; the run goes on from the page as they left it. */
  Resumed = "resumed",
  /** No one clicked Resume within the handover time limit; the run stops. */
  TimedOut = "timed_out",
  /** The person clicked Stop run. */
  StoppedByPerson = "stopped_by_person",
  /** The launcher cancelled the run during the wait. */
  CancelledByLauncher = "cancelled_by_launcher",
  /** The step needs a person and the run had no visible window, so it fails without waiting. */
  NoWindow = "no_window",
}

/**
 * One handover line Studio printed.
 *
 * Output shape: `{ state: "waiting", instruction: "Type the code X texted you, then click Resume", stepNumber: 3, timeoutSeconds: 300 }`
 */
export interface IStudioUserHandoverEvent {
  /** Whether the wait starts or ended. */
  state: UserHandoverStateEnum;
  /** The one-sentence instruction shown to the person. */
  instruction: string;
  /** The 1-based step that hands over. */
  stepNumber: number;
  /** How long Studio waits for the person; on a waiting line only, and absent when Studio named none. */
  timeoutSeconds?: number;
  /** How the wait ended; on every ended line. */
  outcome?: UserHandoverOutcomeEnum;
}

/** Told each handover line Studio prints, in order. */
export type StudioUserHandoverListener = (handoverEvent: IStudioUserHandoverEvent) => void;

/**
 * A run's latest handover to the person at the computer, as the run record keeps it.
 *
 * Output shape: `{ state: "ended", instruction: "Type the code X texted you, then click Resume", stepNumber: 3, startedAt: "2026-12-07T10:00:00.000Z", outcome: "resumed" }`
 */
export interface IRunUserHandover {
  /** Whether Studio still waits for the person. */
  state: UserHandoverStateEnum;
  /** The one-sentence instruction shown to the person. */
  instruction: string;
  /** The 1-based step that hands over. */
  stepNumber: number;
  /** When the wait started (ISO 8601); when Studio reported the ending, for a handover that never waited. */
  startedAt: string;
  /** How the wait ended; absent while it lasts. */
  outcome?: UserHandoverOutcomeEnum;
}

/** Told each change to a run's handover record, in order. */
export type RunUserHandoverListener = (userHandover: IRunUserHandover) => void;
