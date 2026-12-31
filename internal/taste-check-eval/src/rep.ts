/** One rep of a scenario: a fresh sandbox, the artifact made through the hooks, the check run, and the grade. */

import { performance } from "node:perf_hooks";

import { TasteConsumer } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { listTasteApplications } from "../../../packages/mcps/src/shared/taste-profile/effect/taste-effect-store.js";
import { HostId } from "../../../packages/mcps/src/shared/hosts/types.js";
import { createDefaultTasteCheckDeps } from "../../../src/taste-check/check-deps.js";
import { readTasteCheckLedger } from "../../../src/taste-check/check-ledger-store.js";
import { getTasteCheckSessionPaths } from "../../../src/taste-check/check-paths.js";
import { runTasteCheck } from "../../../src/taste-check/check-run.js";
import type { ITasteCheckOutcome } from "../../../src/taste-check/types.js";
import { triggerTasteEvalArtifact } from "./artifact-trigger.js";
import { TASTE_EVAL_CLOSING_MESSAGE, TASTE_EVAL_SESSION_ID } from "./constants.js";
import { gradeTasteEvalRep } from "./grade.js";
import { createTasteEvalJudgeMeter } from "./judge-meter.js";
import { createTasteEvalPictureRenderer } from "./picture-render.js";
import { createTasteEvalSandbox, removeTasteEvalSandbox } from "./sandbox.js";
import type {
  ILoadedTasteEvalSuite,
  ITasteEvalObservation,
  ITasteEvalRepOptions,
  ITasteEvalRepResult,
  ITasteEvalSandbox,
  ITasteEvalScenario,
  ITasteEvalTriggerOutcome,
} from "./types.js";

function observeTasteCheck(sandbox: ITasteEvalSandbox, triggerOutcome: ITasteEvalTriggerOutcome, checkOutcome: ITasteCheckOutcome): ITasteEvalObservation {
  const sessionPaths = getTasteCheckSessionPaths(sandbox.dataDir, TASTE_EVAL_SESSION_ID);
  const ledger = readTasteCheckLedger(sessionPaths, TASTE_EVAL_SESSION_ID, new Date().toISOString());
  const checkApplications = listTasteApplications(sandbox.dataDir).filter((application) => application.consumer === TasteConsumer.ArtifactCheck);
  return {
    isJournaled: triggerOutcome.isJournaled,
    recordedDisciplineIds: Object.values(ledger.artifacts).map((record) => record.disciplineId),
    judgedArtifactCount: checkOutcome.judgedArtifactCount,
    uncheckedNotes: checkOutcome.uncheckedNotes,
    outcomes: Object.fromEntries(checkApplications.map((application) => [application.preferenceId, application.outcome])),
    violationShows: Object.fromEntries(
      [...checkOutcome.standingViolations, ...checkOutcome.advisoryFindings].map((finding) => [finding.preferenceId, finding.shows]),
    ),
  };
}

/**
 * Run one rep in a fresh sandbox, which it removes after.
 * @param loadedSuite - The scenario's suite.
 * @param scenario - The scenario.
 * @param repIndex - The rep's index, from 1.
 * @param repOptions - What to run with instead of the machine's judge and ffmpeg: a scripted judge in tests.
 * @returns The rep's result.
 */
export function runTasteEvalRep(
  loadedSuite: ILoadedTasteEvalSuite,
  scenario: ITasteEvalScenario,
  repIndex: number,
  repOptions: ITasteEvalRepOptions = {},
): ITasteEvalRepResult {
  const startedAtMs = Date.now();
  const sandbox = createTasteEvalSandbox(scenario.rows);
  try {
    const triggerOutcome = triggerTasteEvalArtifact(sandbox, scenario.artifact, repOptions.renderPicture ?? createTasteEvalPictureRenderer());
    const judgeMeter = createTasteEvalJudgeMeter();
    // The sandbox's taste is the scenario's own, and an eval never waits on the machine's usage.
    const deps = createDefaultTasteCheckDeps({
      dataDir: sandbox.dataDir,
      isUsageNearLimit: () => false,
      resolveProjectId: () => undefined,
      ...repOptions.checkDeps,
      askJudge: judgeMeter.meter(repOptions.checkDeps?.askJudge ?? judgeMeter.askMachineJudge),
    });
    const checkStartedAtMs = performance.now();
    const checkOutcome = runTasteCheck(
      {
        sessionId: TASTE_EVAL_SESSION_ID,
        trigger: triggerOutcome.checkTrigger,
        cwd: sandbox.repoDir,
        host: HostId.ClaudeCode,
        lastAssistantMessage: TASTE_EVAL_CLOSING_MESSAGE,
        ...(triggerOutcome.namedEvents.length === 0 ? {} : { namedEvents: triggerOutcome.namedEvents }),
      },
      deps,
    );
    const checkPerformance = { checkMs: performance.now() - checkStartedAtMs, ...judgeMeter.tally };
    const observation = observeTasteCheck(sandbox, triggerOutcome, checkOutcome);
    const failures = gradeTasteEvalRep(scenario, loadedSuite.suite.discipline, observation);
    return {
      scenarioName: scenario.name,
      repIndex: repIndex,
      isPassed: failures.length === 0,
      failures: failures,
      durationMs: Date.now() - startedAtMs,
      observation: observation,
      checkPerformance: checkPerformance,
    };
  } finally {
    removeTasteEvalSandbox(sandbox);
  }
}
