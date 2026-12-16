/**
 * Pick the model for a machine from the measured tier table, or take the one the user named.
 */

import {
  DERIVED_MODEL_TAG_PREFIX,
  MODEL_SIZES_ON_DISK_GB,
  MODEL_TIERS,
  NAMED_MODEL_BASIS,
  NO_TIER_GUIDANCE,
} from "./local-setup-constants.js";
import { ModelMeasurement, type IMachineProfile, type IModelChoice, type IModelTier } from "./local-setup-types.js";

/**
 * The tier a machine falls in, if any.
 * @param machine - What was read.
 */
export function findModelTier(machine: IMachineProfile): IModelTier | undefined {
  return MODEL_TIERS.find(
    (tier) => tier.gpuVendor === machine.gpuVendor && machine.gpuMemoryGb >= tier.minimumGpuMemoryGb,
  );
}

function describeTier(tier: IModelTier): string {
  return `${tier.label}. ${tier.basis}`;
}

/**
 * Choose the model: the named one on any machine, else the machine's tier, else none.
 * A named model carries its tier's label only when it is the model the tier gives this machine.
 *
 * @param machine - What was read.
 * @param requestedModel - The model named with `--model`.
 *
 * Output shape: `{ model: "qwen3.8:27b", measurement: "measured", reason: "NVIDIA GPU, 24 GB or more. Measured: ...", sizeOnDiskGb: 17 }`
 */
export function chooseModel(machine: IMachineProfile, requestedModel?: string): IModelChoice {
  const tier = findModelTier(machine);
  const namedModel = requestedModel?.trim();

  if (namedModel) {
    const namedModelTier = tier?.model === namedModel ? tier : undefined;
    return {
      model: namedModel,
      measurement: namedModelTier?.measurement ?? ModelMeasurement.NotMeasured,
      reason: namedModelTier ? describeTier(namedModelTier) : NAMED_MODEL_BASIS,
      sizeOnDiskGb: MODEL_SIZES_ON_DISK_GB[namedModel],
    };
  }

  if (!tier) {
    return {
      measurement: ModelMeasurement.NotMeasured,
      reason: NO_TIER_GUIDANCE,
    };
  }

  return {
    model: tier.model,
    measurement: tier.measurement,
    reason: describeTier(tier),
    sizeOnDiskGb: MODEL_SIZES_ON_DISK_GB[tier.model],
  };
}

/**
 * The Ollama tag the setup creates for a model, so its context setting never changes the user's own tag.
 * @param model - The pulled model, e.g. `qwen3.8:27b`.
 * @returns E.g. `muggle-qwen3.8-27b`.
 */
export function buildDerivedModelTag(model: string): string {
  return `${DERIVED_MODEL_TAG_PREFIX}${model.replaceAll(":", "-")}`;
}
