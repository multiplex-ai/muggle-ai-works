import type { ICommandRun } from "../install/types.js";
import type { IHarnessSessionOptions } from "../session/types.js";
import type { EvalOutcome } from "../types.js";

/** One harness's Load result. */
export interface ILoadEvalResult {
  hostId: string;
  outcome: EvalOutcome;
  /** Why it failed or skipped, or what the harness reported. */
  detail?: string;
  /** The harness's status command run, kept as evidence. */
  statusRun?: ICommandRun;
}

/** How a Load run is configured. */
export interface ILoadEvalOptions extends IHarnessSessionOptions {
  /** Fail, rather than skip, when the harness's CLI is not installed (CI). */
  isHarnessCliRequired: boolean;
}

/** The JSON report the Load eval writes. */
export interface ILoadEvalReport {
  generatedAt: string;
  results: ILoadEvalResult[];
}
