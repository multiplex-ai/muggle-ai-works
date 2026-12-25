import { describe, expect, it } from "vitest";

import { FAILURE_CAUSE_CATALOG } from "../mcp/tools/e2e/failure-cause-constants.js";
import { FailureCauseCode } from "../mcp/tools/e2e/failure-cause-types.js";
import { OUT_OF_BALANCE_TOP_UP_LINE } from "../mcp/tools/local/studio-verdict-line-constants.js";
import {
  OWNER_PAYMENT_METHOD_NEXT_STEP,
  OWNER_TOP_UP_NEXT_STEP,
  OWNER_WALLET_REQUEST_STEP,
} from "../shared/wallet-owner-request-constants.js";
import { WALLET_SPEND_TOOL_NAMES } from "./helpers/wallet-spend-tool-constants.js";

describe("wallet guidance", () => {
  it("hands a top-up and a declined card to an owner wallet request", () => {
    expect(FAILURE_CAUSE_CATALOG[FailureCauseCode.AutoTopUpDeclined].nextAction).toBe(OWNER_PAYMENT_METHOD_NEXT_STEP);
    expect(OWNER_PAYMENT_METHOD_NEXT_STEP).toContain("owner `wallet` request");
    expect(OUT_OF_BALANCE_TOP_UP_LINE).toContain(OWNER_TOP_UP_NEXT_STEP);
  });

  it("names where the billing link comes from on a refused call and on a stopped run", () => {
    expect(OWNER_WALLET_REQUEST_STEP).toContain("a refused call's `dashboardUrl`");
    expect(OWNER_WALLET_REQUEST_STEP).toContain("for a stopped run, the `dashboardUrl` `muggle-remote-wallet-payment-method-list` returns");
  });

  it("names no wallet spend tool in any failure guidance", () => {
    const guidance = [
      OUT_OF_BALANCE_TOP_UP_LINE,
      ...Object.values(FAILURE_CAUSE_CATALOG).flatMap((entry) => [entry.summary, entry.nextAction]),
    ].join("\n");

    for (const spendTool of WALLET_SPEND_TOOL_NAMES) expect(guidance, spendTool).not.toContain(spendTool);
  });
});
