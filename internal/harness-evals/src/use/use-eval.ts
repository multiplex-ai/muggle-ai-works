import { findHostEntry } from "../../../../packages/mcps/src/shared/hosts/host-catalog.js";
import type { IHostCatalogEntry } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { describeMissingHarnessCli, findHarnessDriver } from "../drivers/registry.js";
import type { IHarnessDriver, IHarnessHeadlessSession } from "../drivers/types.js";
import { prepareHarnessSession, readSessionTrace } from "../session/harness-session.js";
import type { IHarnessEvalRuntime } from "../session/types.js";
import { EvalOutcome } from "../types.js";
import { USE_SESSION_TIMEOUT_MS } from "./constants.js";
import { selectUseScenarios } from "./scenarios.js";
import type { IUseEvalOptions, IUseEvalResult, IUseRepResult, IUseScenarioResult, IUseRunTarget, UseScenario } from "./types.js";
import { judgeUseRep, judgeUseScenario, requiredPassingReps } from "./verdict.js";

/** Everything one harness's reps share. */
interface IUseHarness {
  catalogEntry: IHostCatalogEntry;
  driver: IHarnessDriver;
  headlessSession: IHarnessHeadlessSession;
}

function skippedResult (hostId: string, detail: string): IUseEvalResult {
  return { hostId: hostId, outcome: EvalOutcome.Skipped, detail: detail, scenarioResults: [] };
}

function runUseRep (
  useHarness: IUseHarness,
  scenario: UseScenario,
  rep: number,
  options: IUseEvalOptions,
  runtime: IHarnessEvalRuntime,
): IUseRepResult {
  const session = prepareHarnessSession(useHarness.catalogEntry, useHarness.driver, options, runtime);
  try {
    const commandLine = useHarness.headlessSession.buildCommandLine({ prompt: scenario.prompt }, session.childEnvironment);
    const sessionRun = runtime.runCommand({
      executable: commandLine.executable,
      args: commandLine.args,
      env: session.childEnvironment,
      timeoutMs: USE_SESSION_TIMEOUT_MS,
      cwd: session.workspaceDirectory,
    });
    const tracedRequests = readSessionTrace(session, runtime);
    const finalMessage = useHarness.headlessSession.readSession({ stdout: sessionRun.stdout, toolCallTrace: "" }).finalMessage;
    return {
      ...judgeUseRep(scenario, tracedRequests, finalMessage),
      rep: rep,
      sessionExitCode: sessionRun.exitCode,
      finalMessage: finalMessage,
      tracedRequests: tracedRequests,
    };
  } finally {
    runtime.removeIsolatedHome(session.isolatedHome);
  }
}

function runUseScenario (useHarness: IUseHarness, scenario: UseScenario, options: IUseEvalOptions, runtime: IHarnessEvalRuntime): IUseScenarioResult {
  const repResults = Array.from({ length: options.reps }, (_unused, repIndex) => {
    const repResult = runUseRep(useHarness, scenario, repIndex + 1, options, runtime);
    options.reportProgress?.(`  ${scenario.id} rep ${repResult.rep}/${options.reps}: ${repResult.isPassed ? "passed" : `failed (${repResult.failure})`}`);
    return repResult;
  });
  return {
    scenarioId: scenario.id,
    outcome: judgeUseScenario(repResults),
    passedReps: repResults.filter((repResult) => repResult.isPassed).length,
    requiredPassingReps: requiredPassingReps(options.reps),
    repResults: repResults,
  };
}

/**
 * Prove an agent in a harness reaches for the right skill: run each scenario the target owes as a headless one-shot
 * against the recording server, `reps` times, and judge each from the trace. Skips, never fails, when the harness
 * has no Use support or its credential is not set.
 */
export function runUseEval (
  target: IUseRunTarget,
  scenarios: readonly UseScenario[],
  options: IUseEvalOptions,
  runtime: IHarnessEvalRuntime,
): IUseEvalResult {
  const catalogEntry = findHostEntry(target.hostId);
  const driver = findHarnessDriver(target.hostId);
  if (!catalogEntry || !driver) return skippedResult(target.hostId, "no harness driver for this host");
  const headlessSession = driver.headlessSession;
  if (!driver.use || !headlessSession || !catalogEntry.configFile) return skippedResult(target.hostId, "the driver declares no Use support");
  if (!runtime.baseEnvironment[driver.use.credentialEnvVar]) {
    return skippedResult(target.hostId, `set the ${driver.use.credentialEnvVar} secret to run this harness`);
  }
  const selectedScenarios = selectUseScenarios(scenarios, target.targetSkills);
  if (selectedScenarios.length === 0) {
    return skippedResult(target.hostId, `no scenario targets ${target.targetSkills?.join(", ") ?? "any skill"}`);
  }
  const harnessExecutable = headlessSession.buildCommandLine({ prompt: "" }, runtime.baseEnvironment).executable;
  if (!runtime.isExecutableOnPath(harnessExecutable, runtime.baseEnvironment)) {
    const missingCliDetail = describeMissingHarnessCli(driver, harnessExecutable);
    return options.isHarnessCliRequired
      ? { hostId: target.hostId, outcome: EvalOutcome.Failed, detail: missingCliDetail, scenarioResults: [] }
      : skippedResult(target.hostId, missingCliDetail);
  }

  const useHarness: IUseHarness = { catalogEntry: catalogEntry, driver: driver, headlessSession: headlessSession };
  const scenarioResults = selectedScenarios.map((scenario) => runUseScenario(useHarness, scenario, options, runtime));
  const isEveryScenarioPassed = scenarioResults.every((scenarioResult) => scenarioResult.outcome === EvalOutcome.Passed);
  return { hostId: target.hostId, outcome: isEveryScenarioPassed ? EvalOutcome.Passed : EvalOutcome.Failed, scenarioResults: scenarioResults };
}
