/**
 * The check's record: one application per judged row, from the artifact check, naming the artifact; a kept violation
 * gains its reason. Findings never become signals.
 */

import { annotateKeptTasteViolations, appendTasteApplications } from "../../packages/mcps/src/shared/taste-profile/effect/taste-effect-store.js";
import { TasteConsumer } from "../../packages/mcps/src/shared/taste-profile/effect/types.js";
import type { ITasteCheckFinding, ITasteKeptViolation } from "./types.js";

/**
 * Record each finding as an application of its row.
 * @param findings - The findings of one check.
 * @param dataDir - Muggle home directory.
 */
export function recordTasteCheckFindings(findings: readonly ITasteCheckFinding[], dataDir: string): void {
  appendTasteApplications(
    findings.map((finding) => ({
      preferenceId: finding.preferenceId,
      consumer: TasteConsumer.ArtifactCheck,
      outcome: finding.outcome,
      ref: finding.artifactRef,
      recordedAt: finding.judgedAt,
      artifactDisciplineId: finding.disciplineId,
    })),
    dataDir,
  );
}

/**
 * Mark the applications of kept violations with why the agent kept them.
 * @param keptFindings - Each kept violation with its finding.
 * @param keptAt - ISO-8601 time they were kept.
 * @param dataDir - Muggle home directory.
 */
export function recordKeptTasteViolations(
  keptFindings: readonly { finding: ITasteCheckFinding; keptViolation: ITasteKeptViolation }[],
  keptAt: string,
  dataDir: string,
): void {
  annotateKeptTasteViolations(
    keptFindings.map(({ finding, keptViolation }) => ({
      preferenceId: finding.preferenceId,
      ref: finding.artifactRef,
      recordedAt: finding.judgedAt,
      keptReason: keptViolation.reason,
      keptNote: keptViolation.note,
    })),
    keptAt,
    dataDir,
  );
}
