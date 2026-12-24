/** What a remote tool returns when its upstream call or local handler fails with a gateway error. */
export interface IGatewayErrorToolOutput {
  /** The MCP error code, e.g. `INSUFFICIENT_BALANCE`. */
  error: string;
  /** The backend's own reason code when its body named one, else the MCP error code. */
  code: string;
  /** What happened and the next step, in prose. */
  message: string;
  /** Every fact the backend's error body carried besides its message. */
  details?: Record<string, unknown>;
  /** The billing page the owner tops up on, on an `INSUFFICIENT_BALANCE` refusal. */
  dashboardUrl?: string;
}

/** Whose wallet pays for a refused call, as an `INSUFFICIENT_BALANCE` refusal's `details.payingWalletKind` names it. */
export enum PayingWalletKind {
  /** The signed-in user's own wallet. */
  Personal = "personal",
  /** An organization's wallet. */
  Organization = "organization",
}
