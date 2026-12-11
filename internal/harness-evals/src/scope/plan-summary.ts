import { EvalLevel } from "../types.js";
import type { IEvalPlan } from "../types.js";
import { PLAN_LEVELS_OUTPUT_NAME, PLAN_SUMMARY_HEADING, SUMMARY_REASONS_PER_RUN } from "./constants.js";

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

/**
 * The plan's levels as a GitHub step output line, so a job can gate the steps that need a level's runs.
 *
 * Output shape: `levels=install,use\n`; `levels=\n` for a scoped-out plan.
 */
export function renderPlanLevelsOutput (plan: IEvalPlan): string {
  const plannedLevels = Object.values(EvalLevel).filter((level) => plan.entries.some((entry) => entry.level === level));
  return `${PLAN_LEVELS_OUTPUT_NAME}=${plannedLevels.join(",")}\n`;
}
