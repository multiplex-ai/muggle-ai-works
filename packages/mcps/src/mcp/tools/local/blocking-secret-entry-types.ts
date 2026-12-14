import type {
  InputRequestKindEnum,
  IRunUserHandover,
  RunUserHandoverListener,
} from "../../local/services/studio-user-handover-types.js";

/** One secret input request a blocking execute call answered through Muggle Works' secret entry page. */
export interface IBlockingSecretEntryRequest {
  stepNumber: number;
  kind: InputRequestKindEnum;
  /** Why the page did not reach the person: it was not served, or the browser did not open it. */
  openingProblem?: string;
  /** The request's record once its wait ended. */
  endedHandover?: IRunUserHandover;
}

/** Answers a blocking execute call's secret input requests through Muggle Works' secret entry page while the call waits for the run's end. */
export interface IBlockingSecretEntryWatch {
  /** Opens the page for each new waiting account, card or payment request, and notes how each one ended. */
  onUserHandover: RunUserHandoverListener;
  /** The report's lines for those requests, once every page opening settled; metadata only, never a value. */
  formatReportLinesAsync: () => Promise<string[]>;
}
