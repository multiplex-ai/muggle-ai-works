/**
 * Renders the taste profile as the human-readable `profile.md`.
 */

import type { ITasteEffectSummary, ITastePreferenceEffect } from "./effect/types.js";
import {
  TASTE_ALLOWANCE_LABELS,
  TASTE_SECTION_CHARACTER_BUDGET,
  TASTE_SECTION_UPLOAD_STATUS_LABELS,
  TASTE_TIME_SOURCE_LABELS,
  TASTE_USER_SECTION_NAME,
} from "./constants.js";
import {
  listTasteDisciplineHeadings,
  resolveTasteDisciplineLabel,
  sortTasteCustomDisciplines,
} from "./taste-custom-discipline.js";
import { listNamedTasteSections } from "./taste-named-sections.js";
import {
  TasteSectionUploadStatus,
  type ITasteBuildOverflow,
  type ITasteCustomDiscipline,
  type ITasteEvidence,
  type ITasteJoinedPreference,
  type ITasteProfile,
  type ITasteSection,
  type ITasteSectionUploadReport,
  type TasteTimeSource,
} from "./types.js";

function toSingleLine(multilineText: string): string {
  return multilineText.replace(/\s+/g, " ").trim();
}

function renderTime(isoTime: string, timeSource?: TasteTimeSource): string {
  return timeSource === undefined ? isoTime : `${isoTime} (estimated from ${TASTE_TIME_SOURCE_LABELS[timeSource]})`;
}

// Labelled times on one line, leaving out the ones a record does not carry.
function joinTimes(labelledTimes: readonly [string, string | undefined][]): string {
  return labelledTimes.flatMap(([timeLabel, renderedTime]) => (renderedTime === undefined ? [] : [`${timeLabel}: ${renderedTime}`])).join(" · ");
}

function renderUploadTime(uploadReport: ITasteSectionUploadReport | undefined): string {
  if (uploadReport === undefined || uploadReport.status === TasteSectionUploadStatus.NeverUploaded) {
    return TASTE_SECTION_UPLOAD_STATUS_LABELS[TasteSectionUploadStatus.NeverUploaded];
  }
  return `${uploadReport.uploadedAt} — ${TASTE_SECTION_UPLOAD_STATUS_LABELS[uploadReport.status]}`;
}

function renderSectionTimesLine(
  tasteSection: ITasteSection<ITasteJoinedPreference>,
  uploadReport: ITasteSectionUploadReport | undefined,
): string {
  return joinTimes([
    ["Created", tasteSection.createdAt === undefined ? undefined : renderTime(tasteSection.createdAt, tasteSection.createdAtSource)],
    ["Updated", tasteSection.updatedAt],
    ["Distilled", tasteSection.distilledAt],
    ["Last uploaded", renderUploadTime(uploadReport)],
  ]);
}

function renderPreferenceTimesLine(preference: ITasteJoinedPreference): string {
  return `- ${joinTimes([
    ["Created", preference.createdAt === undefined ? undefined : renderTime(preference.createdAt, preference.createdAtSource)],
    ["First seen", preference.firstSeenAt],
    ["Updated", preference.updatedAt],
    ["Last seen", preference.lastSeenAt],
  ])}`;
}

function renderEvidenceLine(evidence: ITasteEvidence): string {
  const sourceSuffix = evidence.sourceRef === undefined ? "" : `, ${toSingleLine(evidence.sourceRef)}`;
  return `  - "${toSingleLine(evidence.excerpt)}" (${evidence.kind}, ${evidence.recordedAt}${sourceSuffix})`;
}

function renderExampleLines(preference: ITasteJoinedPreference): string[] {
  if (preference.examples === undefined) {
    return [];
  }
  return [
    `- Follows: ${toSingleLine(preference.examples.follows)}`,
    `- Breaks: ${toSingleLine(preference.examples.breaks)}`,
    ...(preference.examples.writtenAt === undefined ? [] : [`- Examples written: ${preference.examples.writtenAt}`]),
  ];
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
  const hasArtifactCheckRecord = preferenceEffect.firstJudgmentCount > 0 || preferenceEffect.missedViolationCount > 0;
  return [
    `- Applications: ${preferenceEffect.applicationCount} (held ${preferenceEffect.heldCount}, violated ${preferenceEffect.violatedCount})`,
    `- Repeat corrections since first seen: ${preferenceEffect.repeatCorrectionCount} (last two weeks ${preferenceEffect.recentRepeatCorrectionCount}, two before ${preferenceEffect.priorRepeatCorrectionCount})${renderEffectMarks(preferenceEffect)}`,
    ...(hasArtifactCheckRecord
      ? [
          `- Artifact check, last two weeks: ${preferenceEffect.firstJudgmentCount} first judgments, ${preferenceEffect.firstJudgmentViolatedCount} violated at first; ${preferenceEffect.missedViolationCount} missed violations${preferenceEffect.isViolatedAtFirstJudgment ? " — **not taking hold**" : ""}`,
        ]
      : []),
    `- Last comparison: ${lastComparison}`,
  ];
}

function renderAbsorbedLines(preference: ITasteJoinedPreference): string[] {
  if (preference.absorbed === undefined || preference.absorbed.length === 0) {
    return [];
  }
  return [
    "- Absorbed:",
    ...preference.absorbed.map(
      (absorbedPreference) =>
        `  - ${absorbedPreference.id}: ${toSingleLine(absorbedPreference.statement)}${absorbedPreference.absorbedAt === undefined ? "" : ` (merged ${absorbedPreference.absorbedAt})`}`,
    ),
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
    renderPreferenceTimesLine(preference),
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

function renderArtifactCheckLines(
  effectSummary: ITasteEffectSummary,
  customDisciplines: readonly ITasteCustomDiscipline[],
): string[] {
  const artifactCheck = effectSummary.artifactCheck;
  if (artifactCheck.judgedCount === 0) {
    return [];
  }
  return [
    `Artifact check: ${artifactCheck.judgedCount} findings, ${artifactCheck.heldCount} held, ${artifactCheck.violatedCount} violated, ${artifactCheck.notObservableCount} not observable; ${artifactCheck.keptCount} violations kept with a reason.`,
    ...Object.entries(artifactCheck.disciplineRecords).map(
      ([disciplineId, disciplineRecord]) =>
        `- ${resolveTasteDisciplineLabel(disciplineId, customDisciplines)}: ${disciplineRecord.judgedCount} findings, ${disciplineRecord.violatedCount} violated, ${disciplineRecord.disputedCount} disputed, ${disciplineRecord.missedViolationCount} missed violations`,
    ),
  ];
}

function renderEffectSummary(
  effectSummary: ITasteEffectSummary,
  customDisciplines: readonly ITasteCustomDiscipline[],
): string[] {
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
    ...renderArtifactCheckLines(effectSummary, customDisciplines),
    comparisonLine,
    "",
  ];
}

function renderCustomDisciplines(customDisciplines: readonly ITasteCustomDiscipline[]): string[] {
  return [
    "## Custom disciplines",
    "",
    ...sortTasteCustomDisciplines(customDisciplines).map(
      (customDiscipline) =>
        `- ${toSingleLine(customDiscipline.name)} (${customDiscipline.id}): ${toSingleLine(customDiscipline.coversLine)} — ${joinTimes([
          ["created", customDiscipline.createdAt],
          ["updated", customDiscipline.updatedAt],
        ])}`,
    ),
    "",
  ];
}

function renderSection(
  sectionName: string,
  tasteSection: ITasteSection<ITasteJoinedPreference>,
  uploadReport: ITasteSectionUploadReport | undefined,
  effectSummary: ITasteEffectSummary | undefined,
  customDisciplines: readonly ITasteCustomDiscipline[],
): string[] {
  const sectionHeading = sectionName === TASTE_USER_SECTION_NAME ? "User-wide" : `Project ${sectionName}`;
  const sectionLines = [`## ${sectionHeading}`, "", renderSectionTimesLine(tasteSection, uploadReport), ""];
  if (tasteSection.preferences.length === 0) {
    return [...sectionLines, "No preferences.", ""];
  }

  const disciplineHeadings = listTasteDisciplineHeadings(
    customDisciplines,
    tasteSection.preferences.map((preference) => preference.discipline),
  );
  for (const [discipline, disciplineLabel] of disciplineHeadings) {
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
 * Markdown view of the profile: when the profile was created and last changed, each custom discipline with its covers
 * line when there are any, a note on the last build that did not fit when one is given, the effect summary when one is
 * given, then the user-wide section, then each project section; inside each, rows grouped by discipline (the built-ins,
 * then custom disciplines by name, then General) with their id, scope, subject, category, support, created, first-seen,
 * updated and last-seen times and effect, then their context entry beneath: context, examples with their written time,
 * evidence and the rules merged into them with each merge's time, under a line giving the section's created, updated,
 * distilled and last uploaded times and whether the local copy still matches the upload. An estimated creation time
 * names its source.
 * @param tasteProfile - The local profile, each row joined with its context entry.
 * @param uploadReports - Upload status keyed by `user` or project id.
 * @param effectSummary - Applications, repeat corrections and the last comparison; omitted, the view shows no effect.
 * @param buildOverflow - The last build that could not fit; omitted when the last build fit.
 * @param customDisciplines - The user's custom disciplines; none by default.
 * @returns The markdown document.
 */
export function renderTasteProfileView(
  tasteProfile: ITasteProfile<ITasteJoinedPreference>,
  uploadReports: Record<string, ITasteSectionUploadReport>,
  effectSummary?: ITasteEffectSummary,
  buildOverflow?: ITasteBuildOverflow,
  customDisciplines: readonly ITasteCustomDiscipline[] = [],
): string {
  const viewLines = [
    "# Muggle taste profile",
    "",
    "Readable copy of `profile.json` and `context.json`, rewritten on every change. Edit the profile with /muggle-taste-profile; changes made here are not read back.",
    "",
    ...(tasteProfile.createdAt === undefined
      ? []
      : [
          `Profile ${joinTimes([
            ["created", renderTime(tasteProfile.createdAt, tasteProfile.createdAtSource)],
            ["updated", tasteProfile.updatedAt],
          ])}`,
          "",
        ]),
    ...(customDisciplines.length === 0 ? [] : renderCustomDisciplines(customDisciplines)),
    ...(buildOverflow === undefined ? [] : renderBuildOverflow(buildOverflow)),
  ];
  const namedSections = listNamedTasteSections(tasteProfile);
  if (namedSections.length === 0) {
    viewLines.push("No sections yet. Build the profile with /muggle-taste-profile.", "");
  } else if (effectSummary !== undefined) {
    viewLines.push(...renderEffectSummary(effectSummary, customDisciplines));
  }
  for (const [sectionName, tasteSection] of namedSections) {
    viewLines.push(...renderSection(sectionName, tasteSection, uploadReports[sectionName], effectSummary, customDisciplines));
  }
  return `${viewLines.join("\n").trimEnd()}\n`;
}