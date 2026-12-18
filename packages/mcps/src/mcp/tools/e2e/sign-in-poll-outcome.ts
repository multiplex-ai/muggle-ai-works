import { GatewayError, McpErrorCode } from "../../e2e/types.js";
import { DeviceCodePollStatus } from "../../local/types/index.js";
import type { IDeviceCodePollResult } from "../../local/types/index.js";

const FINAL_SIGN_IN_FAILURES: ReadonlySet<DeviceCodePollStatus> = new Set([
  DeviceCodePollStatus.Expired,
  DeviceCodePollStatus.Denied,
]);

/**
 * Fail the sign-in tool when its code can never complete, so the agent sees an error and starts sign-in again.
 *
 * @param pollResult - The latest poll of the sign-in code.
 * @throws GatewayError (`UNAUTHORIZED`) when the code expired or the user denied it.
 */
export function assertSignInCanContinue(pollResult: IDeviceCodePollResult): void {
  if (!FINAL_SIGN_IN_FAILURES.has(pollResult.status)) {
    return;
  }
  throw new GatewayError({
    code: McpErrorCode.UNAUTHORIZED,
    message: pollResult.message,
    details: { status: pollResult.status },
  });
}
