import { RegeneratesEachRunReason } from "./regenerates-each-run-types.js";

/** What a replay result says about why it generated instead, by reason. */
export const REGENERATES_EACH_RUN_EXPLANATIONS: Record<RegeneratesEachRunReason, string> = {
  [RegeneratesEachRunReason.AlwaysGenerates]: "this test case is set to always generate, so every run regenerates its script",
  [RegeneratesEachRunReason.StartsFromFreshAccount]:
    "this test case starts from a fresh account, so every run regenerates its script instead of replaying a recording",
};
