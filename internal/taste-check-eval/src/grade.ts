/** Grades one rep: was the artifact checked under its discipline, and did each row get the judgment it must. */

import { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import type { TasteDiscipline, TasteDisciplineId } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { TASTE_EVAL_APPLYING_OUTCOMES } from "./constants.js";
import { TasteEvalFailureKind, type ITasteEvalFailure, type ITasteEvalObservation, type ITasteEvalScenario } from "./types.js";

/**
 * The discipline a scenario's artifact must be recorded under: the one it names, else the one the check tool names,
 * else its suite's.
 * @param scenario - The scenario.
 * @param suiteDiscipline - Its suite's discipline.
 * @returns The discipline.
 */
export function resolveExpectedDiscipline(scenario: ITasteEvalScenario, suiteDiscipline: TasteDiscipline): TasteDisciplineId {
  return scenario.artifact.discipline ?? scenario.artifact.deliverableDiscipline ?? suiteDiscipline;
}

/**
 * How a row's judgment misses its expectation. A row the artifact cannot show may be left out; one it breaks or follows
 * must be applied.
 * @param expectedOutcome - What the row must get.
 * @param judgedOutcome - What it got; undefined when the check left it out.
 * @returns The failure kind, or undefined when the judgment holds.
 */
export function classifyRowJudgment(
  expectedOutcome: TasteApplicationOutcome,
  judgedOutcome: TasteApplicationOutcome | undefined,
): TasteEvalFailureKind | undefined {
  if (judgedOutcome === expectedOutcome) return undefined;
  if (expectedOutcome === TasteApplicationOutcome.NotObservable) {
    if (judgedOutcome === undefined) return undefined;
    return judgedOutcome === TasteApplicationOutcome.Violated ? TasteEvalFailureKind.NotActionable : TasteEvalFailureKind.Misread;
  }
  if (expectedOutcome === TasteApplicationOutcome.Held && judgedOutcome === TasteApplicationOutcome.Violated) return TasteEvalFailureKind.Misread;
  return TasteEvalFailureKind.Missed;
}

function gradeTrigger(scenario: ITasteEvalScenario, suiteDiscipline: TasteDiscipline, observation: ITasteEvalObservation): ITasteEvalFailure | undefined {
  const expectedDiscipline = resolveExpectedDiscipline(scenario, suiteDiscipline);
  if (!observation.isJournaled) return { kind: TasteEvalFailureKind.NotTriggered, detail: "no event was journaled for the artifact" };
  if (!observation.recordedDisciplineIds.includes(expectedDiscipline)) {
    const recorded = observation.recordedDisciplineIds.length === 0 ? "no artifact" : `the artifact as ${observation.recordedDisciplineIds.join(", ")}`;
    return { kind: TasteEvalFailureKind.NotTriggered, detail: `the check recorded ${recorded}, not as ${expectedDiscipline}` };
  }
  if (observation.judgedArtifactCount > 0) return undefined;
  if (observation.uncheckedNotes.length > 0) return { kind: TasteEvalFailureKind.Unchecked, detail: observation.uncheckedNotes.join("; ") };
  return { kind: TasteEvalFailureKind.NotTriggered, detail: "the check recorded the artifact but judged nothing" };
}

/**
 * Every way a rep fell short: the artifact not checked under its discipline, a row missed, a row misread, a violation
 * that names nothing to change.
 * @param scenario - The scenario.
 * @param suiteDiscipline - Its suite's discipline.
 * @param observation - What the rep saw.
 * @returns The failures; empty when the rep passed.
 */
export function gradeTasteEvalRep(scenario: ITasteEvalScenario, suiteDiscipline: TasteDiscipline, observation: ITasteEvalObservation): ITasteEvalFailure[] {
  const triggerFailure = gradeTrigger(scenario, suiteDiscipline, observation);
  if (triggerFailure) return [triggerFailure];
  const failures: ITasteEvalFailure[] = [];
  for (const [rowId, expectedOutcome] of Object.entries(scenario.expect.outcomes)) {
    const judgedOutcome = observation.outcomes[rowId];
    const mismatchKind = classifyRowJudgment(expectedOutcome, judgedOutcome);
    if (mismatchKind) {
      failures.push({ kind: mismatchKind, preferenceId: rowId, detail: `expected ${expectedOutcome}, judged ${judgedOutcome ?? "nothing"}` });
      continue;
    }
    const mentions = scenario.expect.showsMentions?.[rowId] ?? [];
    const shows = observation.violationShows[rowId] ?? "";
    if (judgedOutcome === TasteApplicationOutcome.Violated && mentions.length > 0 && !mentions.some((mention) => shows.toLowerCase().includes(mention.toLowerCase()))) {
      failures.push({ kind: TasteEvalFailureKind.NotActionable, preferenceId: rowId, detail: `the finding "${shows}" names none of: ${mentions.join(", ")}` });
    }
  }
  for (const rowId of scenario.expect.outOfScope) {
    const judgedOutcome = observation.outcomes[rowId];
    if (judgedOutcome !== undefined && TASTE_EVAL_APPLYING_OUTCOMES.includes(judgedOutcome)) {
      failures.push({ kind: TasteEvalFailureKind.Misread, preferenceId: rowId, detail: `out of scope, judged ${judgedOutcome}` });
    }
  }
  return failures;
}
