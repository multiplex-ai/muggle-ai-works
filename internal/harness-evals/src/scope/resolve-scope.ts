import { findHostEntry } from "../../../../packages/mcps/src/shared/hosts/host-catalog.js";
import type { HostId } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { findHarnessDriver, hostsRunningLevel, resolveHarnessLevels, resolveHarnessMatrix } from "../drivers/registry.js";
import { EvalLevel } from "../types.js";
import type { IEvalPlan, IEvalPlanEntry } from "../types.js";
import { FULL_RUN_REASON, SCOPE_RULES, SCOPED_OUT_REASON } from "./constants.js";
import { ScopeTarget } from "./types.js";
import type { IScopeOptions, IScopeRule } from "./types.js";

/** A run a rule asks for, before runs from several paths are merged. */
interface IRequestedRun {
  hostId: HostId;
  level: EvalLevel;
  targetSkill?: string;
}

function everyRun (): IRequestedRun[] {
  return resolveHarnessMatrix().flatMap((matrixRow) => matrixRow.levels.map((level) => ({ hostId: matrixRow.hostId, level: level })));
}

function runsAtLevel (level: EvalLevel, targetSkill?: string): IRequestedRun[] {
  return hostsRunningLevel(level).map((hostId) => ({ hostId: hostId, level: level, targetSkill: targetSkill }));
}

function runsForRule (rule: IScopeRule, pathMatch: RegExpExecArray): IRequestedRun[] {
  switch (rule.target) {
    case ScopeTarget.Everything:
      return everyRun();
    case ScopeTarget.EveryLevelOfDriverHost: {
      const driver = findHarnessDriver(pathMatch.groups?.host ?? "");
      // A directory under drivers/ that is no harness's driver is shared driver code: it can move every run.
      if (!driver) return everyRun();
      return resolveHarnessLevels(driver).map((level) => ({ hostId: driver.hostId, level: level }));
    }
    case ScopeTarget.InstallEveryConfigFileHarness:
      return runsAtLevel(EvalLevel.Install);
    case ScopeTarget.InstallHarnessesOfFormat:
      return runsAtLevel(EvalLevel.Install).filter((run) => findHostEntry(run.hostId)?.configFile?.format === rule.configFormat);
    case ScopeTarget.UseScenariosOfSkill:
      return runsAtLevel(EvalLevel.Use, pathMatch.groups?.skill);
    case ScopeTarget.LoadAndUseEveryHarness:
      return [...runsAtLevel(EvalLevel.Load), ...runsAtLevel(EvalLevel.Use)];
  }
}

function normalizeChangedPath (changedPath: string): string {
  return changedPath.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Merge a run into the plan: reasons accumulate, and an unfiltered Use run widens a skill-limited one to every scenario. */
function mergeRun (entriesByKey: Map<string, IEvalPlanEntry>, requestedRun: IRequestedRun, reason: string): void {
  const entryKey = `${requestedRun.hostId}|${requestedRun.level}`;
  const existingEntry = entriesByKey.get(entryKey);
  if (!existingEntry) {
    entriesByKey.set(entryKey, {
      hostId: requestedRun.hostId,
      level: requestedRun.level,
      ...(requestedRun.targetSkill ? { targetSkills: [requestedRun.targetSkill] } : {}),
      reasons: [reason],
    });
    return;
  }
  if (!existingEntry.reasons.includes(reason)) existingEntry.reasons.push(reason);
  if (!requestedRun.targetSkill) {
    delete existingEntry.targetSkills;
  } else if (existingEntry.targetSkills && !existingEntry.targetSkills.includes(requestedRun.targetSkill)) {
    existingEntry.targetSkills.push(requestedRun.targetSkill);
  }
}

function sortPlanEntries (entries: IEvalPlanEntry[]): IEvalPlanEntry[] {
  const hostOrder = resolveHarnessMatrix().map((matrixRow) => matrixRow.hostId);
  const levelOrder = Object.values(EvalLevel);
  return [...entries].sort((first, second) =>
    hostOrder.indexOf(first.hostId) - hostOrder.indexOf(second.hostId)
    || levelOrder.indexOf(first.level) - levelOrder.indexOf(second.level));
}

/**
 * The harness eval runs a change owes: each changed path takes the first scope rule it matches, and the runs
 * are merged with the paths that pulled them in. A full run bypasses the rules.
 *
 * Output shape: `{ isFullRun: false, entries: [{ hostId: "mistral-vibe", level: "install", reasons: ["packages/mcps/src/shared/hosts/host-config-toml.ts"] }] }`
 */
export function resolveEvalPlan (changedPaths: readonly string[], options: IScopeOptions): IEvalPlan {
  const entriesByKey = new Map<string, IEvalPlanEntry>();
  if (options.isFullRun) {
    everyRun().forEach((requestedRun) => mergeRun(entriesByKey, requestedRun, FULL_RUN_REASON));
  } else {
    for (const changedPath of changedPaths.map(normalizeChangedPath).filter((normalizedPath) => normalizedPath !== "")) {
      const matchedRule = SCOPE_RULES.find((rule) => rule.pathPattern.test(changedPath));
      const pathMatch = matchedRule?.pathPattern.exec(changedPath);
      if (!matchedRule || !pathMatch) continue;
      runsForRule(matchedRule, pathMatch).forEach((requestedRun) => mergeRun(entriesByKey, requestedRun, changedPath));
    }
  }
  const entries = sortPlanEntries([...entriesByKey.values()]);
  return entries.length === 0
    ? { isFullRun: options.isFullRun, entries: entries, scopedOutReason: SCOPED_OUT_REASON }
    : { isFullRun: options.isFullRun, entries: entries };
}
