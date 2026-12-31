/**
 * The judge's questions and the checks on its answers: one call per discipline's artifacts within the per-call bounds,
 * and one that confirms each reported violation against its row's context entry.
 */

import { TasteApplicationOutcome } from "../../packages/mcps/src/shared/taste-profile/effect/types.js";
import { TasteDiscipline, type TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import type { SmallModelImage } from "../taste-capture/types.js";
import {
  TASTE_CHECK_CALL_MAX_CHARACTERS,
  TASTE_CHECK_CALL_MAX_FRAMES,
  TASTE_CHECK_CALL_MAX_IMAGES,
  TASTE_CHECK_JUDGED_OUTCOMES,
  TASTE_CHECK_KIND_ONLY_DISCIPLINES,
  TASTE_CHECK_SHOWS_MAX_CHARACTERS,
} from "./constants.js";
import {
  TasteArtifactMedium,
  TasteConfirmVerdict,
  type ITasteCheckBatch,
  type ITasteCheckRow,
  type ITasteJudgeCallInput,
  type ITasteJudgeCallPlan,
  type ITasteJudgedArtifact,
  type ITasteJudgeFinding,
} from "./types.js";

function isRecord(candidate: unknown): candidate is Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null;
}

function trimShows(shows: unknown): string {
  return typeof shows === "string" ? shows.trim().slice(0, TASTE_CHECK_SHOWS_MAX_CHARACTERS) : "";
}

/**
 * The artifacts one call carries: in order, while the call stays within its characters, images and frames; the rest
 * wait for the next check. The first artifact always goes, so one too large for a call is still judged on its part.
 * @param artifacts - One discipline's changed artifacts.
 * @returns The plan.
 */
export function planJudgeCall(artifacts: readonly ITasteJudgedArtifact[]): ITasteJudgeCallPlan {
  const plan: ITasteJudgeCallPlan = { artifacts: [], deferredArtifacts: [] };
  let characterCount = 0;
  let imageCount = 0;
  let frameCount = 0;
  for (const artifact of artifacts) {
    const isVideo = artifact.record.medium === TasteArtifactMedium.Video;
    const nextCharacterCount = characterCount + (artifact.text?.length ?? 0);
    const nextImageCount = imageCount + (isVideo ? 0 : artifact.images.length);
    const nextFrameCount = frameCount + (isVideo ? artifact.images.length : 0);
    const isWithinBounds =
      nextCharacterCount <= TASTE_CHECK_CALL_MAX_CHARACTERS &&
      nextImageCount <= TASTE_CHECK_CALL_MAX_IMAGES &&
      nextFrameCount <= TASTE_CHECK_CALL_MAX_FRAMES &&
      !(frameCount > 0 && nextImageCount > 0) &&
      !(imageCount > 0 && nextFrameCount > 0);
    if (plan.artifacts.length > 0 && !isWithinBounds) {
      plan.deferredArtifacts.push(artifact);
      continue;
    }
    plan.artifacts.push(artifact);
    characterCount = nextCharacterCount;
    imageCount = nextImageCount;
    frameCount = nextFrameCount;
  }
  return plan;
}

function describeArtifacts(artifacts: readonly ITasteJudgedArtifact[]): { described: Record<string, unknown>[]; images: SmallModelImage[] } {
  const images: SmallModelImage[] = [];
  const described = artifacts.map((artifact) => {
    const imageNumbers = artifact.images.map((image) => images.push(image));
    return {
      artifactRef: artifact.record.artifactRef,
      disciplineId: artifact.record.disciplineId,
      ...(artifact.text === undefined ? {} : { text: artifact.text, isChangedPartOnly: artifact.isChangedPartOnly }),
      ...(imageNumbers.length === 0 ? {} : { imageNumbers: imageNumbers }),
    };
  });
  return { described: described, images: images };
}

/**
 * The judging call's input: the rows, the custom disciplines' covers lines, and the artifacts with their images.
 * @param batch - One discipline's rows and custom disciplines.
 * @param artifacts - The artifacts the call carries.
 * @returns The input and the images, numbered from 1 in order.
 */
export function buildJudgeCallInput(batch: ITasteCheckBatch, artifacts: readonly ITasteJudgedArtifact[]): ITasteJudgeCallInput {
  const { described, images } = describeArtifacts(artifacts);
  return {
    input: {
      rows: batch.rows.map((row) => ({ preferenceId: row.preferenceId, disciplineId: row.disciplineId, rule: row.statement, scope: row.appliesWhen })),
      ...(batch.customDisciplines.length === 0
        ? {}
        : {
            customDisciplines: batch.customDisciplines.map((customDiscipline) => ({
              id: customDiscipline.id,
              name: customDiscipline.name,
              coversLine: customDiscipline.coversLine,
            })),
          }),
      artifacts: described,
    },
    images: images,
  };
}

function resolveAnsweredDiscipline(
  givenDisciplineId: TasteDisciplineId,
  answeredDisciplineId: unknown,
  batch: ITasteCheckBatch,
): TasteDisciplineId {
  if (TASTE_CHECK_KIND_ONLY_DISCIPLINES.includes(givenDisciplineId as TasteDiscipline)) return givenDisciplineId;
  const isCustomPlacement = batch.customDisciplines.some((customDiscipline) => customDiscipline.id === answeredDisciplineId);
  return isCustomPlacement ? (answeredDisciplineId as TasteDisciplineId) : givenDisciplineId;
}

/**
 * The judge's findings that hold up: each names an artifact of the call, a row of the discipline it was judged as or
 * of General, and a judged outcome; one per artifact and row.
 * @param answer - The raw answer list.
 * @param batch - The batch the call came from.
 * @param artifacts - The artifacts the call carried.
 * @returns The findings.
 */
export function validateJudgeAnswer(
  answer: readonly unknown[],
  batch: ITasteCheckBatch,
  artifacts: readonly ITasteJudgedArtifact[],
): ITasteJudgeFinding[] {
  const artifactsByRef = new Map(artifacts.map((artifact) => [artifact.record.artifactRef, artifact]));
  const seenKeys = new Set<string>();
  const findings: ITasteJudgeFinding[] = [];
  for (const answeredArtifact of answer) {
    if (!isRecord(answeredArtifact) || typeof answeredArtifact.artifactRef !== "string") continue;
    const artifact = artifactsByRef.get(answeredArtifact.artifactRef);
    if (!artifact || !Array.isArray(answeredArtifact.findings)) continue;
    const disciplineId = resolveAnsweredDiscipline(artifact.record.disciplineId, answeredArtifact.disciplineId, batch);
    const allowedIds = new Set(
      batch.rows
        .filter((row) => row.disciplineId === disciplineId || row.disciplineId === TasteDiscipline.General)
        .map((row) => row.preferenceId),
    );
    for (const answeredFinding of answeredArtifact.findings) {
      if (!isRecord(answeredFinding) || typeof answeredFinding.preferenceId !== "string") continue;
      const outcome = answeredFinding.outcome as TasteApplicationOutcome;
      const findingKey = `${artifact.record.artifactRef}\n${answeredFinding.preferenceId}`;
      if (!allowedIds.has(answeredFinding.preferenceId) || !TASTE_CHECK_JUDGED_OUTCOMES.includes(outcome) || seenKeys.has(findingKey)) continue;
      seenKeys.add(findingKey);
      findings.push({
        artifactRef: artifact.record.artifactRef,
        disciplineId: disciplineId,
        preferenceId: answeredFinding.preferenceId,
        outcome: outcome,
        shows: trimShows(answeredFinding.shows),
      });
    }
  }
  return findings;
}

/**
 * The confirming call's input: each violation with its row's rule, scope, context and examples, beside the artifacts
 * it was found in.
 * @param violations - The violations to confirm.
 * @param rowsById - The batch's rows by preference id.
 * @param artifacts - The artifacts the judging call carried.
 * @returns The input and its images.
 */
export function buildConfirmCallInput(
  violations: readonly ITasteJudgeFinding[],
  rowsById: ReadonlyMap<string, ITasteCheckRow>,
  artifacts: readonly ITasteJudgedArtifact[],
): ITasteJudgeCallInput {
  const violatedRefs = new Set(violations.map((violation) => violation.artifactRef));
  const { described, images } = describeArtifacts(artifacts.filter((artifact) => violatedRefs.has(artifact.record.artifactRef)));
  return {
    input: {
      artifacts: described.map(({ disciplineId: _disciplineId, ...artifactFields }) => artifactFields),
      violations: violations.map((violation, violationIndex) => {
        const row = rowsById.get(violation.preferenceId);
        return {
          findingKey: String(violationIndex),
          artifactRef: violation.artifactRef,
          rule: row?.statement ?? "",
          scope: row?.appliesWhen ?? "",
          context: row?.context ?? "",
          ...(row?.examples ? { examples: { follows: row.examples.follows, breaks: row.examples.breaks } } : {}),
          shows: violation.shows,
        };
      }),
    },
    images: images,
  };
}

/**
 * The violations after confirmation: a confirmed one stands with what decided it, a refuted one is held, one the rule
 * does not reach and one left unanswered are dropped.
 * @param violations - The violations sent.
 * @param answer - The raw confirmation list.
 * @returns The settled findings.
 */
export function applyConfirmAnswer(violations: readonly ITasteJudgeFinding[], answer: readonly unknown[]): ITasteJudgeFinding[] {
  const confirmationsByKey = new Map<string, Record<string, unknown>>();
  for (const confirmation of answer) {
    if (isRecord(confirmation) && typeof confirmation.findingKey === "string") confirmationsByKey.set(confirmation.findingKey, confirmation);
  }
  return violations.flatMap((violation, violationIndex) => {
    const confirmation = confirmationsByKey.get(String(violationIndex));
    const shows = trimShows(confirmation?.shows) || violation.shows;
    if (confirmation?.outcome === TasteConfirmVerdict.Violated) return [{ ...violation, shows: shows }];
    if (confirmation?.outcome === TasteConfirmVerdict.Held) return [{ ...violation, outcome: TasteApplicationOutcome.Held, shows: shows }];
    return [];
  });
}
