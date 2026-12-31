import {
  type IRunUserHandover,
  type RunUserHandoverListener,
  UserHandoverStateEnum,
} from "../../local/services/studio-user-handover-types.js";
import type { IFirstRunWaitSignal } from "./first-run-wait-signal-types.js";

/**
 * Build what lets an interactive call return at the run's first wait: a handover listener that notes the first
 * waiting record (and passes every record on), and a race between the run and that first wait. Outside interactive
 * mode the call never returns at a wait and never asks the person for anything: no host form, no secret entry page.
 *
 * @param params.isInteractive - Whether the caller explicitly turned interactive mode on; off, the race always waits
 * for the run.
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
  return {
    onUserHandover: (userHandover: IRunUserHandover, runId: string) => {
      params.onUserHandover?.(userHandover, runId);
      if (userHandover.state === UserHandoverStateEnum.Waiting) resolveFirstWait(runId);
    },
    raceRunAsync: async (runPromise: Promise<unknown>) => {
      if (!params.isInteractive) {
        await runPromise;
        return null;
      }
      return await Promise.race([runPromise.then(() => null), firstWait]);
    },
  };
}
