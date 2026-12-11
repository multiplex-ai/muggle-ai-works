import { z } from "zod";

const nonEmptyText = z.string().trim().min(1);

/** A scenario that must open a skill and make its first required tool call. */
const POSITIVE_USE_SCENARIO_SCHEMA = z.strictObject({
  id: nonEmptyText,
  prompt: nonEmptyText,
  expectedSkill: nonEmptyText,
  expectedFirstTool: nonEmptyText,
  requiredArgumentKeys: z.array(nonEmptyText),
});

/** A scenario that must open no skill and call no tool. */
const NEGATIVE_USE_SCENARIO_SCHEMA = z.strictObject({
  id: nonEmptyText,
  prompt: nonEmptyText,
  isNegative: z.literal(true),
});

/** The Use scenario file: `{ "scenarios": [...] }`, each scenario positive or negative, never a mix. */
export const USE_SCENARIO_FILE_SCHEMA = z.strictObject({
  scenarios: z.array(z.union([POSITIVE_USE_SCENARIO_SCHEMA, NEGATIVE_USE_SCENARIO_SCHEMA])).min(1),
});
