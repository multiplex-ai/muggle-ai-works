import {
  type IRunUserHandover,
  type RunUserHandoverListener,
  UserHandoverStateEnum,
} from "../../local/services/studio-user-handover-types.js";
import { createBlockingSecretEntryWatch } from "./blocking-secret-entry.js";
import type { IFirstRunWaitSignal } from "./first-run-wait-signal-types.js";

/**
 * Build what lets an interactive call return at the run's first wait: a handover listener that notes the first
 * waiting record (and passes every record on), and a race between the run and that first wait. Outside interactive
 * mode the listener also opens Muggle Works' secret entry page for each account, card or payment request.
 *
 * @param params.isInteractive - Whether the call returns at a wait; off, the race always waits for the run.
 * @param params.onUserHandover - The call's own handover listener, such as its progress updates.
 * @returns The signal.
 */
export function createFirstRunWaitSignal(params: {
  isInteractive: boolean;
  onUserHandover: RunUserHandoverListener | undefined;
}): IFirstRunWaitSignal {
  let resolveFirstWait: (runId: string) => void = () => undefined;
  const firstWait = new Promise<string>((resolve) => {
    resolveFirstWait = resolve;
  });
  const blockingSecretEntry = params.isInteractive ? undefined : createBlockingSecretEntryWatch();
  return {
    onUserHandover: (userHandover: IRunUserHandover, runId: string) => {
      params.onUserHandover?.(userHandover, runId);
      blockingSecretEntry?.onUserHandover(userHandover, runId);
      if (userHandover.state === UserHandoverStateEnum.Waiting) resolveFirstWait(runId);
    },
    raceRunAsync: async (runPromise: Promise<unknown>) => {
      if (!params.isInteractive) {
        await runPromise;
        return null;
      }
      return await Promise.race([runPromise.then(() => null), firstWait]);
    },
    formatSecretEntryReportLinesAsync: async () => (await blockingSecretEntry?.formatReportLinesAsync()) ?? [],
  };
}
