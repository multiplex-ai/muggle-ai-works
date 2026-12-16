/**
 * Renders the taste profile as the human-readable `profile.md`.
 */

import type { ITasteEffectSummary, ITastePreferenceEffect } from "./effect/types.js";
import {
  TASTE_ALLOWANCE_LABELS,
  TASTE_DISCIPLINE_LABELS,
  TASTE_SECTION_CHARACTER_BUDGET,
  TASTE_SECTION_UPLOAD_STATUS_LABELS,
  TASTE_USER_SECTION_NAME,
} from "./constants.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import {
  TasteSectionUploadStatus,
  type ITasteBuildOverflow,
  type ITasteEvidence,
  type ITasteJoinedPreference,
  type ITasteProfile,
  type ITasteSection,
  type ITasteSectionUploadReport,
} from "./types.js";

function toSingleLine(multilineText: string): string {
  return multilineText.replace(/\s+/g, " ").trim();
}

function renderUploadLine(uploadReport: ITasteSectionUploadReport | undefined): string {
  if (uploadReport === undefined || uploadReport.status === TasteSectionUploadStatus.NeverUploaded) {
    return `Last uploaded: ${TASTE_SECTION_UPLOAD_STATUS_LABELS[TasteSectionUploadStatus.NeverUploaded]}`;
  }
  return `Last uploaded: ${uploadReport.uploadedAt} — ${TASTE_SECTION_UPLOAD_STATUS_LABELS[uploadReport.status]}`;
}

function renderEvidenceLine(evidence: ITasteEvidence): string {
  const sourceSuffix = evidence.sourceRef === undefined ? "" : `, ${toSingleLine(evidence.sourceRef)}`;
  return `  - "${toSingleLine(evidence.excerpt)}" (${evidence.kind}, ${evidence.recordedAt}${sourceSuffix})`;
}

function renderExampleLines(preference: ITasteJoinedPreference): string[] {
  if (preference.examples === undefined) {
    return [];
  }
  return [`- Follows: ${toSingleLine(preference.examples.follows)}`, `- Breaks: ${toSingleLine(preference.examples.breaks)}`];
}

function formatPercentagePoints(followRateDifference: number): string {
  const percentagePoints = Math.round(followRateDifference * 100);
  return `${percentagePoints > 0 ? "+" : ""}${percentagePoints} points`;
}

function renderEffectMarks(preferenceEffect: ITastePreferenceEffect): string {
  const effectMarks = [
    ...(preferenceEffect.isNotTakingHold ? ["**not taking hold**"] : []),
    ...(preferenceEffect.isDeadWeight ? ["**dead weight**"] : []),
  ];
  return effectMarks.length === 0 ? "" : ` — ${effectMarks.join(", ")}`;
}

function renderPreferenceEffectLines(preferenceEffect: ITastePreferenceEffect | undefined): string[] {
  if (preferenceEffect === undefined) {
    return [];
  }
  const lastComparison =
    preferenceEffect.lastComparisonDifference === undefined
      ? "never compared"
      : formatPercentagePoints(preferenceEffect.lastComparisonDifference);
  return [
    `- Applications: ${preferenceEffect.applicationCount} (held ${preferenceEffect.heldCount}, violated ${preferenceEffect.violatedCount})`,
    `- Repeat corrections since first seen: ${preferenceEffect.repeatCorrectionCount} (last two weeks ${preferenceEffect.recentRepeatCorrectionCount}, two before ${preferenceEffect.priorRepeatCorrectionCount})${renderEffectMarks(preferenceEffect)}`,
    `- Last comparison: ${lastComparison}`,
  ];
}

function renderAbsorbedLines(preference: ITasteJoinedPreference): string[] {
  if (preference.absorbed === undefined || preference.absorbed.length === 0) {
    return [];
  }
  return [
    "- Absorbed:",
    ...preference.absorbed.map((absorbedPreference) => `  - ${absorbedPreference.id}: ${toSingleLine(absorbedPreference.statement)}`),
  ];
}

function renderPreference(preference: ITasteJoinedPreference, effectSummary: ITasteEffectSummary | undefined): string[] {
  const preferenceEffect = preference.id === undefined ? undefined : effectSummary?.preferenceEffects[preference.id];
  return [
    `#### ${toSingleLine(preference.statement)}`,
    "",
    ...(preference.id === undefined ? [] : [`- Id: ${preference.id}`]),
    `- Applies when: ${toSingleLine(preference.appliesWhen)}`,
    ...(preference.subject === undefined ? [] : [`- Subject: ${preference.subject}`]),
    `- Category: ${preference.category}`,
    `- Signals: ${preference.signalCount}`,
    `- Last seen: ${preference.lastSeenAt}`,
    ...renderPreferenceEffectLines(preferenceEffect),
    ...(preference.context === undefined ? [] : [`- Context: ${toSingleLine(preference.context)}`]),
    ...renderExampleLines(preference),
    "- Evidence:",
    ...preference.evidence.map((evidence) => renderEvidenceLine(evidence)),
    ...renderAbsorbedLines(preference),
    "",
  ];
}

function renderBuildOverflow(buildOverflow: ITasteBuildOverflow): string[] {
  return [
    "## Last build did not fit",
    "",
    `${buildOverflow.recordedAt}: a build could not fit an allowance after every merge, so it wrote nothing. The profile below stands, and its new signals stay pending.`,
    ...buildOverflow.overBudgetSections.map(
      (violation) =>
        `- ${violation.sectionName} (${TASTE_ALLOWANCE_LABELS[violation.allowance]}): ${violation.characterCount} of ${TASTE_SECTION_CHARACTER_BUDGET} characters, ${violation.characterCount - TASTE_SECTION_CHARACTER_BUDGET} over`,
    ),
    "",
  ];
}

function renderEffectSummary(effectSummary: ITasteEffectSummary): string[] {
  const lastComparison = effectSummary.lastComparison;
  const comparisonLine =
    lastComparison === undefined
      ? "Last comparison: none yet. Run one with /muggle-taste-profile compare."
      : `Last comparison: ${lastComparison.comparedAt}, the profile moved ${formatPercentagePoints(lastComparison.overallDifference)} of situations toward your taste. Report: ${lastComparison.reportPath}`;
  return [
    "## Effect",
    "",
    `Last ${effectSummary.windowDays} days: ${effectSummary.appliedPreferenceCount} preferences applied, ${effectSummary.heldCount} held, ${effectSummary.violatedCount} violated.`,
    `Repeat corrections: ${effectSummary.recentRepeatCorrectionCount} in the last ${effectSummary.windowDays} days, ${effectSummary.priorRepeatCorrectionCount} in the ${effectSummary.windowDays} before.`,
    comparisonLine,
    "",
  ];
}

function renderSection(
  sectionName: string,
  tasteSection: ITasteSection<ITasteJoinedPreference>,
  uploadReport: ITasteSectionUploadReport | undefined,
  effectSummary: ITasteEffectSummary | undefined,
): string[] {
  const sectionHeading = sectionName === TASTE_USER_SECTION_NAME ? "User-wide" : `Project ${sectionName}`;
  const sectionLines = [`## ${sectionHeading}`, "", renderUploadLine(uploadReport), `Distilled: ${tasteSection.distilledAt}`, ""];
  if (tasteSection.preferences.length === 0) {
    return [...sectionLines, "No preferences.", ""];
  }

  for (const [discipline, disciplineLabel] of Object.entries(TASTE_DISCIPLINE_LABELS)) {
    const disciplinePreferences = tasteSection.preferences.filter((preference) => preference.discipline === discipline);
    if (disciplinePreferences.length === 0) {
      continue;
    }
    sectionLines.push(`### ${disciplineLabel}`, "");
    for (const preference of disciplinePreferences) {
      sectionLines.push(...renderPreference(preference, effectSummary));
    }
  }
  return sectionLines;
}

/**
 * Markdown view of the profile: a note on the last build that did not fit when one is given, the effect summary when
 * one is given, then the user-wide section, then each project section; inside each, rows grouped by discipline with
 * their id, scope, subject, category, support and effect, then their context entry beneath: context, examples,
 * evidence and the rules merged into them, under a line saying when the section was last uploaded and whether the
 * local copy still matches it.
 * @param tasteProfile - The local profile, each row joined with its context entry.
 * @param uploadReports - Upload status keyed by `user` or project id.
 * @param effectSummary - Applications, repeat corrections and the last comparison; omitted, the view shows no effect.
 * @param buildOverflow - The last build that could not fit; omitted when the last build fit.
 * @returns The markdown document.
 */
export function renderTasteProfileView(
  tasteProfile: ITasteProfile<ITasteJoinedPreference>,
  uploadReports: Record<string, ITasteSectionUploadReport>,
  effectSummary?: ITasteEffectSummary,
  buildOverflow?: ITasteBuildOverflow,
): string {
  const viewLines = [
    "# Muggle taste profile",
    "",
    "Readable copy of `profile.json` and `context.json`, rewritten on every change. Edit the profile with /muggle-taste-profile; changes made here are not read back.",
    "",
    ...(buildOverflow === undefined ? [] : renderBuildOverflow(buildOverflow)),
  ];
  const namedSections = listNamedTasteSections(tasteProfile);
  if (namedSections.length === 0) {
    viewLines.push("No sections yet. Build the profile with /muggle-taste-profile.", "");
  } else if (effectSummary !== undefined) {
    viewLines.push(...renderEffectSummary(effectSummary));
  }
  for (const [sectionName, tasteSection] of namedSections) {
    viewLines.push(...renderSection(sectionName, tasteSection, uploadReports[sectionName], effectSummary));
  }
  return `${viewLines.join("\n").trimEnd()}\n`;
}