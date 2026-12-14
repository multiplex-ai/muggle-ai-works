import type { RunUserHandoverListener } from "../../local/services/studio-user-handover-types.js";

/** Lets an interactive execute call return at the run's first wait, and a blocking one answer secret requests. */
export interface IFirstRunWaitSignal {
  /** Passes each handover record to the call's listener and notes the first wait. */
  onUserHandover: RunUserHandoverListener;
  /**
   * Resolves with the run's id at its first wait in interactive mode, or null once the run settled first; outside
   * interactive mode, null once the run settled.
   */
  raceRunAsync: (runPromise: Promise<unknown>) => Promise<string | null>;
  /** The report's lines for the secret requests a blocking call answered in Works' secret entry page; none in interactive mode. */
  formatSecretEntryReportLinesAsync: () => Promise<string[]>;
}
