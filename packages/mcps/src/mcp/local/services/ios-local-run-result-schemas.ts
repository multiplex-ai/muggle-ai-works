import { z } from "zod";

import { LlmSource } from "../../../shared/llm-source/llm-source-types.js";
import { IosRunVerdictEnum } from "../../e2e/contracts/ios-pool-types.js";
import {
  IosLocalRunInconclusiveReasonEnum,
  IosLocalRunJobKindEnum,
  IosLocalRunProofStepEnum,
  IosLocalRunStatusEnum,
  IosLocalRunStepOutcomeEnum,
  type IosLocalRunResult,
} from "../types/ios-local-run-types.js";

const RESULT_BASE_FIELDS = {
  runId: z.string(),
  status: z.nativeEnum(IosLocalRunStatusEnum),
  inconclusiveReason: z.nativeEnum(IosLocalRunInconclusiveReasonEnum).optional(),
  evidence: z.string(),
  startedAtMs: z.number(),
  finishedAtMs: z.number(),
};

/** A plain name, so no reader can be led out of the run's screenshot folder. */
const ScreenshotFileNameSchema = z.string().regex(/^[\w-]+\.jpe?g$/);

const StepSchema = z.object({
  stepIndex: z.number().int().nonnegative(),
  occurredAtMs: z.number(),
  description: z.string(),
  actionName: z.string(),
  outcome: z.nativeEnum(IosLocalRunStepOutcomeEnum),
  screenshotFileName: ScreenshotFileNameSchema.optional(),
  tapMarker: z.object({ x: z.number(), y: z.number() }).optional(),
});

const AppResultSchema = z.object({
  ...RESULT_BASE_FIELDS,
  kind: z.literal(IosLocalRunJobKindEnum.Run),
  verdict: z.nativeEnum(IosRunVerdictEnum).nullable(),
  headline: z.string(),
  summary: z.string(),
  modelSource: z.nativeEnum(LlmSource),
  bundleId: z.string().optional(),
  deviceName: z.string().optional(),
  steps: z.array(StepSchema),
  finalScreenshotFileName: ScreenshotFileNameSchema.optional(),
});

const ProofResultSchema = z.object({
  ...RESULT_BASE_FIELDS,
  kind: z.literal(IosLocalRunJobKindEnum.Proof),
  failedStep: z.nativeEnum(IosLocalRunProofStepEnum).optional(),
});

function isVerdictConsistent(result: IosLocalRunResult): boolean {
  if (result.kind === IosLocalRunJobKindEnum.Proof) return result.status !== IosLocalRunStatusEnum.Failed;
  switch (result.status) {
    case IosLocalRunStatusEnum.Passed:
      return result.verdict === IosRunVerdictEnum.Passed;
    case IosLocalRunStatusEnum.Failed:
      return result.verdict === IosRunVerdictEnum.Failed || result.verdict === IosRunVerdictEnum.GoalUnachievable;
    default:
      return result.verdict === null;
  }
}

/** The result file Studio writes, refused when its status, verdict and reason contradict each other. */
export const IosLocalRunResultSchema = z
  .discriminatedUnion("kind", [AppResultSchema, ProofResultSchema])
  .refine(
    (result) => (result.status === IosLocalRunStatusEnum.Inconclusive) === (result.inconclusiveReason !== undefined),
    { message: "inconclusiveReason must be present exactly when the status is inconclusive" },
  )
  .refine(isVerdictConsistent, { message: "the verdict contradicts the status" });
