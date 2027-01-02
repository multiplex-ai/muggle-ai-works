/** Resolves the runner's command line to the suites it runs: each suite's target, scenarios, gate policy, and carried reports. */

import { loadCarriedReports } from "./carry-forward.js";
import { describeGatePolicy, gatePolicyFor } from "./gate-policy.js";
import { agentGateHostRunnerFor } from "./hosts/registry.js";
import { loadScenarioSuites, scenariosForCadence } from "./scenario.js";
import { loadTargetDefinition } from "./target-definition.js";
import { EvalTargetKind, type AgentScenarioReport, type EvalCliArgs, type PlannedSuite } from "./types.js";

/**
 * The suites `args` selects, each with the scenarios still to run. A scenario
 * an earlier attempt passed (`--carry-forward`) moves to `carriedReports`. A
 * scenario the host's harness cannot run is left out and logged by name.
 *
 * Output shape: `[{ suite, definition, scenarios: [...], gatePolicy: { kind, passThreshold }, carriedReports: [...] }]`
 *
 * @throws when nothing is left to run, or a suite's target kind cannot run on the chosen host.
 */
export function planSuites(args: EvalCliArgs): PlannedSuite[] {
  const hostRunner = agentGateHostRunnerFor(args.host);
  const planned: PlannedSuite[] = [];
  let droppedByCadence = 0;
  let droppedByHost = 0;
  for (const suite of loadScenarioSuites(args.scenariosDir, args.suite)) {
    const target = suite.file.target;
    if (args.requireAgentTarget && target.kind !== EvalTargetKind.Agent) {
      throw new Error(`--agent runs agent suites; ${suite.stem} targets ${target.kind} ${target.name} — name it with --suite`);
    }
    if (!hostRunner.supportedTargetKinds.includes(target.kind)) {
      throw new Error(`${suite.stem} targets ${target.kind} ${target.name}; the ${args.host} harness runs ${hostRunner.supportedTargetKinds.join(" and ")} targets only`);
    }
    const definition = loadTargetDefinition(
      target,
      { agentsDir: args.agentsDir, skillsDir: args.skillsDir },
      hostRunner.isModelPinOverridable ? args.model : undefined,
    );
    const byCadence = scenariosForCadence(suite.file.scenarios, args.cadence);
    droppedByCadence += suite.file.scenarios.length - byCadence.length;
    const matching = args.scenarioFilter
      ? byCadence.filter((scenario) => scenario.name.includes(args.scenarioFilter!))
      : byCadence;
    const selected = matching.filter((scenario) => {
      const unsupported = hostRunner.unsupportedScenarioFeatures(scenario);
      if (unsupported.length === 0) return true;
      droppedByHost += 1;
      console.error(
        `[agent-gate-eval] not run: ${suite.stem}/${scenario.name} uses ${unsupported.join(", ")}, which the ${args.host} harness cannot run`,
      );
      return false;
    });
    const carriedByName = args.carryForwardDir
      ? loadCarriedReports(args.carryForwardDir, suite.stem, args.host)
      : new Map<string, AgentScenarioReport>();
    const carriedReports = selected.flatMap((scenario) => {
      const carried = carriedByName.get(scenario.name);
      return carried ? [carried] : [];
    });
    const scenarios = selected.filter((scenario) => !carriedByName.has(scenario.name));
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
      `Nothing to run: no scenario matches${args.suite ? ` in suite ${args.suite}` : ""}${args.scenarioFilter ? ` --scenario "${args.scenarioFilter}"` : ""}${args.cadence ? ` at --cadence ${args.cadence}` : ""}${droppedByHost > 0 ? `; the ${args.host} harness cannot run the ${droppedByHost} that matched` : ""}`,
    );
  }
  return planned;
}
