import type { ProgressNotification, ProgressToken } from "@modelcontextprotocol/sdk/types.js";

import { createChildLogger } from "../../packages/mcps/src/index.js";
import type { ToolProgressReporter } from "../../packages/mcps/src/index.js";

/**
 * Build the progress reporter for one tool call. Each update goes out as `notifications/progress` under the call's
 * progress token, its progress one higher than the last.
 *
 * @param params.progressToken - The token from the call's `_meta`; absent when the host asked for no progress.
 * @param params.sendNotification - Sends a notification tied to the call being handled.
 * @param params.correlationId - The call's correlation ID, for the log line of an update the host did not take.
 * @returns The reporter, or undefined when the call carries no progress token.
 */
export function createToolProgressReporter(params: {
  progressToken: ProgressToken | undefined;
  sendNotification: ((notification: ProgressNotification) => Promise<void>) | undefined;
  correlationId: string;
}): ToolProgressReporter | undefined {
  const { progressToken, sendNotification } = params;
  if (progressToken === undefined || sendNotification === undefined) return undefined;
  let sentUpdateCount = 0;
  return async (progressMessage: string) => {
    sentUpdateCount += 1;
    try {
      await sendNotification({
        method: "notifications/progress",
        params: { progressToken: progressToken, progress: sentUpdateCount, message: progressMessage },
      });
    } catch (error) {
      createChildLogger(params.correlationId).warn("Host did not take a tool progress update", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
}
