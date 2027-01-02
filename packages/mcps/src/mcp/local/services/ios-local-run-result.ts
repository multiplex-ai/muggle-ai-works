import * as fs from "node:fs";

import { getLogger } from "../../../shared/logger.js";
import { LocalRunStatus } from "../types/enums.js";
import {
  IosLocalRunInconclusiveReasonEnum,
  type IIosLocalRunAppResult,
  type IosLocalRunResult,
} from "../types/ios-local-run-types.js";
import type { IosRunOutcomeUpdates } from "../types/run-result-storage-types.js";
import { RunStopReasonEnum } from "./execution-stop-types.js";
import { IosLocalRunResultSchema } from "./ios-local-run-result-schemas.js";

/** Reads the result Studio wrote for a run or proof; undefined when it is missing, unreadable or not that run's. */
export function readIosLocalRunResult(params: { resultFilePath: string; runId: string }): IosLocalRunResult | undefined {
  // Only fixed descriptions: the file can hold what the run typed, and Node's parse errors quote it.
  const refuse = (problem: string, details: { fieldPaths?: string[] } = {}): undefined => {
    getLogger().warn(`No usable iOS run result: the file ${problem}`, { runId: params.runId, ...details });
    return undefined;
  };

  let text: string;
  try {
    text = fs.readFileSync(params.resultFilePath, "utf-8");
  } catch (error) {
    return refuse((error as NodeJS.ErrnoException).code === "ENOENT" ? "is missing" : "could not be read");
  }
  let contents: unknown;
  try {
    contents = JSON.parse(text);
  } catch {
    return refuse("is not valid JSON");
  }
  const parsed = IosLocalRunResultSchema.safeParse(contents);
  if (!parsed.success) {
    return refuse("has the wrong shape", { fieldPaths: parsed.error.issues.map((issue) => issue.path.join(".")) });
  }
  return parsed.data.runId === params.runId ? parsed.data : refuse("belongs to another run");
}

function buildUpdatesWithoutResult(stopReason: RunStopReasonEnum | undefined): IosRunOutcomeUpdates {
  switch (stopReason) {
    case RunStopReasonEnum.Cancelled:
      return { status: LocalRunStatus.CANCELLED, stopReason: stopReason };
    case RunStopReasonEnum.Timeout:
      return {
        status: LocalRunStatus.INCONCLUSIVE,
        inconclusiveReason: IosLocalRunInconclusiveReasonEnum.RunTimedOut,
        stopReason: stopReason,
      };
    default:
      return {
        status: LocalRunStatus.INCONCLUSIVE,
        inconclusiveReason: IosLocalRunInconclusiveReasonEnum.HarnessFault,
      };
  }
}

/** The record updates for a finished iOS run; Studio's own result wins over why Works stopped the run. */
export function buildIosRunOutcomeUpdates(params: {
  studioResult: IIosLocalRunAppResult | undefined;
  stopReason?: RunStopReasonEnum;
}): IosRunOutcomeUpdates {
  const { studioResult } = params;
  if (studioResult === undefined) return buildUpdatesWithoutResult(params.stopReason);
  return {
    status: studioResult.status,
    ...(studioResult.inconclusiveReason !== undefined && { inconclusiveReason: studioResult.inconclusiveReason }),
    studioReturnedResult: studioResult,
    executionTimeMs: studioResult.finishedAtMs - studioResult.startedAtMs,
  };
}
