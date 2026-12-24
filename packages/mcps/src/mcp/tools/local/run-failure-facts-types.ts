import type { LocalRunTerminalOutcome } from "../../local/types/enums.js";

/**
 * What a stored local run that did not pass tells its cloud upload about how it failed. Each field is absent
 * when the run does not record it.
 */
export interface ILocalRunFailureFacts {
  /** 0-based index of the step the run stopped on. */
  failedStepIndex?: number;
  /** How the run was ended: its time limit, an empty wallet, or the person running it. */
  terminalOutcome?: LocalRunTerminalOutcome;
}
