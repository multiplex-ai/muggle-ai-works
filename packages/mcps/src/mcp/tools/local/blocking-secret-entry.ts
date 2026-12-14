import { getLogger } from "../../../shared/logger.js";
import { SECRET_INPUT_REQUEST_KINDS } from "../../local/services/input-request/input-request-constants.js";
import { presentInputRequestAsync } from "../../local/services/input-request/input-request-presentation.js";
import { ensureMcpTempDirAsync } from "../../local/services/mcp-temp-dir.js";
import { type IRunUserHandover, UserHandoverStateEnum } from "../../local/services/studio-user-handover-types.js";
import { BLOCKING_SECRET_ENTRY_BROWSER_NOT_OPENED_REASON, BLOCKING_SECRET_ENTRY_LABEL } from "./blocking-secret-entry-constants.js";
import type { IBlockingSecretEntryRequest, IBlockingSecretEntryWatch } from "./blocking-secret-entry-types.js";
import { formatUserHandoverLine } from "./user-handover-line.js";

async function openSecretEntryPageAsync(params: {
  runId: string;
  userHandover: IRunUserHandover;
  secretRequest: IBlockingSecretEntryRequest;
}): Promise<void> {
  let openingProblem: string | undefined;
  try {
    const presentation = await presentInputRequestAsync({
      runId: params.runId,
      userHandover: params.userHandover,
      tempDir: await ensureMcpTempDirAsync(),
      formatOutcomeLine: formatUserHandoverLine,
    });
    openingProblem =
      presentation.failureMessage ?? (presentation.isBrowserOpened === false ? BLOCKING_SECRET_ENTRY_BROWSER_NOT_OPENED_REASON : undefined);
  } catch (error) {
    openingProblem = error instanceof Error ? error.message : String(error);
  }
  if (openingProblem === undefined) return;
  params.secretRequest.openingProblem = openingProblem;
  getLogger().warn("Muggle Works' secret entry did not reach the person in a blocking run", {
    runId: params.runId,
    stepNumber: params.secretRequest.stepNumber,
    kind: params.secretRequest.kind,
    error: openingProblem,
  });
}

function formatSecretRequestLines(secretRequest: IBlockingSecretEntryRequest): string[] {
  const requestLabel = `step ${secretRequest.stepNumber} (${secretRequest.kind})`;
  return [
    secretRequest.openingProblem !== undefined
      ? `${BLOCKING_SECRET_ENTRY_LABEL} did not open for ${requestLabel}: ${secretRequest.openingProblem}`
      : "",
    secretRequest.endedHandover !== undefined
      ? formatUserHandoverLine(secretRequest.endedHandover)
      : `${BLOCKING_SECRET_ENTRY_LABEL} for ${requestLabel} got no answer before the run ended`,
  ].filter(Boolean);
}

/**
 * Build what answers a blocking execute call's account, card and payment requests: at each new waiting request of a
 * secret kind it opens Muggle Works' secret entry page, as an interactive call's report does, once per wait, while the
 * call keeps waiting for the run's end. A page that does not open is logged and reported, never thrown. Confirmation
 * and text waits are left alone.
 *
 * @returns The watch.
 */
export function createBlockingSecretEntryWatch(): IBlockingSecretEntryWatch {
  const secretRequestsByHandoverId = new Map<string, IBlockingSecretEntryRequest>();
  const pageOpenings: Array<Promise<void>> = [];
  return {
    onUserHandover: (userHandover: IRunUserHandover, runId: string) => {
      const { handoverId, inputRequest } = userHandover;
      if (handoverId === undefined) return;
      const knownRequest = secretRequestsByHandoverId.get(handoverId);
      if (knownRequest !== undefined) {
        if (userHandover.state === UserHandoverStateEnum.Ended) knownRequest.endedHandover = userHandover;
        return;
      }
      if (
        userHandover.state !== UserHandoverStateEnum.Waiting ||
        inputRequest === undefined ||
        !SECRET_INPUT_REQUEST_KINDS.has(inputRequest.kind)
      ) {
        return;
      }
      const secretRequest: IBlockingSecretEntryRequest = { stepNumber: userHandover.stepNumber, kind: inputRequest.kind };
      secretRequestsByHandoverId.set(handoverId, secretRequest);
      pageOpenings.push(openSecretEntryPageAsync({ runId: runId, userHandover: userHandover, secretRequest: secretRequest }));
    },
    formatReportLinesAsync: async () => {
      await Promise.all(pageOpenings);
      return [...secretRequestsByHandoverId.values()].flatMap(formatSecretRequestLines);
    },
  };
}
