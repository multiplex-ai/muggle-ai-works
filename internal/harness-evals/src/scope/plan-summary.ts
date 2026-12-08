import type { IEvalPlan } from "../types.js";
import { PLAN_SUMMARY_HEADING, SUMMARY_REASONS_PER_RUN } from "./constants.js";

/**
 * The plan as markdown for the run summary: one row per run, naming the paths that pulled it in.
 *
 * Output shape: `### Harness eval plan\n\n| Harness | Level | Scenarios | Pulled in by |\n…| mistral-vibe | install | all | \`…/host-config-toml.ts\` |`
 */
export function renderPlanSummary (plan: IEvalPlan): string {
  if (plan.entries.length === 0) return `${PLAN_SUMMARY_HEADING}\n\n${plan.scopedOutReason ?? ""}\n`;
  const runRows = plan.entries.map((entry) => {
    const scenarioScope = entry.targetSkills ? `skills: ${entry.targetSkills.join(", ")}` : "all";
    const shownReasons = entry.reasons.slice(0, SUMMARY_REASONS_PER_RUN).map((reason) => (plan.isFullRun ? reason : `\`${reason}\``));
    const hiddenReasonCount = entry.reasons.length - shownReasons.length;
    const reasonCells = [...shownReasons, ...(hiddenReasonCount > 0 ? [`and ${hiddenReasonCount} more`] : [])].join("<br>");
    return `| ${entry.hostId} | ${entry.level} | ${scenarioScope} | ${reasonCells} |`;
  });
  return [
    PLAN_SUMMARY_HEADING,
    "",
    `${plan.entries.length} run(s)${plan.isFullRun ? ", full run" : ""}.`,
    "",
    "| Harness | Level | Scenarios | Pulled in by |",
    "| :-- | :-- | :-- | :-- |",
    ...runRows,
    "",
  ].join("\n");
}
