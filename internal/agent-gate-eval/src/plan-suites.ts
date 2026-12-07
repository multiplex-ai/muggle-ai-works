/** Resolves the runner's command line to the suites it runs: each suite's target, scenarios, gate policy, and carried reports. */

import { EvalHost } from "../../skill-gate-eval/src/types.js";
import { loadCarriedReports } from "./carry-forward.js";
import { codexUnsupportedFeatures } from "./codex-harness.js";
import { describeGatePolicy, gatePolicyFor } from "./gate-policy.js";
import { loadScenarioSuites, scenariosForCadence } from "./scenario.js";
import { loadTargetDefinition } from "./target-definition.js";
import { EvalTargetKind, type AgentScenarioReport, type EvalCliArgs, type PlannedSuite } from "./types.js";

/**
 * The suites `args` selects, each with the scenarios still to run. A scenario
 * an earlier attempt passed (`--carry-forward`) moves to `carriedReports`.
 *
 * Output shape: `[{ suite, definition, scenarios: [...], gatePolicy: { kind, passThreshold }, carriedReports: [...] }]`
 *
 * @throws when no scenario matches, or a suite cannot run on the chosen host.
 */
export function planSuites(args: EvalCliArgs): PlannedSuite[] {
  const planned: PlannedSuite[] = [];
  let droppedByCadence = 0;
  for (const suite of loadScenarioSuites(args.scenariosDir, args.suite)) {
    const target = suite.file.target;
    if (args.requireAgentTarget && target.kind !== EvalTargetKind.Agent) {
      throw new Error(`--agent runs agent suites; ${suite.stem} targets ${target.kind} ${target.name} — name it with --suite`);
    }
    if (args.host === EvalHost.Codex && target.kind !== EvalTargetKind.Agent) {
      throw new Error(`${suite.stem} targets ${target.kind} ${target.name}; the Codex harness runs agent targets only`);
    }
    const definition = loadTargetDefinition(
      target,
      { agentsDir: args.agentsDir, skillsDir: args.skillsDir },
      args.host === EvalHost.Claude ? args.model : undefined,
    );
    const byCadence = scenariosForCadence(suite.file.scenarios, args.cadence);
    droppedByCadence += suite.file.scenarios.length - byCadence.length;
    const selected = args.scenarioFilter
      ? byCadence.filter((scenario) => scenario.name.includes(args.scenarioFilter!))
      : byCadence;
    const carriedByName = args.carryForwardDir
      ? loadCarriedReports(args.carryForwardDir, suite.stem, args.host)
      : new Map<string, AgentScenarioReport>();
    const carriedReports = selected.flatMap((scenario) => {
      const carried = carriedByName.get(scenario.name);
      return carried ? [carried] : [];
    });
    const scenarios = selected.filter((scenario) => !carriedByName.has(scenario.name));
    if (args.host === EvalHost.Codex) {
      for (const scenario of scenarios) {
        const unsupported = codexUnsupportedFeatures(scenario);
        if (unsupported.length > 0) {
          throw new Error(`${suite.stem}/${scenario.name} uses ${unsupported.join(", ")}, which the Codex harness cannot run`);
        }
      }
    }
    if (selected.length === 0) continue;
    if (target.kind === EvalTargetKind.Skill && suite.file.passThreshold !== undefined) {
      console.error(
        `[agent-gate-eval] ${suite.stem}: ignoring passThreshold ${suite.file.passThreshold} — skill suites are judged by ${describeGatePolicy(gatePolicyFor(target.kind, undefined))}`,
      );
    }
    if (carriedReports.length > 0) {
      console.error(
        `[agent-gate-eval] ${suite.stem}: carrying forward ${carriedReports.length} scenario(s) an earlier attempt passed: ${carriedReports.map((report) => report.name).join(", ")}`,
      );
    }
    planned.push({
      suite: suite,
      definition: definition,
      scenarios: scenarios,
      gatePolicy: gatePolicyFor(target.kind, suite.file.passThreshold),
      carriedReports: carriedReports,
    });
  }
  if (droppedByCadence > 0) {
    console.error(`[agent-gate-eval] --cadence ${args.cadence} dropped ${droppedByCadence} nightly-only scenario(s)`);
  }
  if (planned.length === 0) {
    throw new Error(
      `Nothing to run: no scenario matches${args.suite ? ` in suite ${args.suite}` : ""}${args.scenarioFilter ? ` --scenario "${args.scenarioFilter}"` : ""}${args.cadence ? ` at --cadence ${args.cadence}` : ""}`,
    );
  }
  return planned;
}
