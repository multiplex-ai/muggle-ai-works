/**
 * Zod schemas for the local taste journal and profile MCP tools.
 */

import { z } from "zod";

import {
  TASTE_CUSTOM_DISCIPLINE_COVERS_LINE_MAX_CHARACTERS,
  TASTE_CUSTOM_DISCIPLINE_ID_PATTERN,
  TASTE_CUSTOM_DISCIPLINE_NAME_MAX_CHARACTERS,
  TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS,
  TASTE_EVIDENCE_MAX_PER_PREFERENCE,
  TASTE_EXAMPLE_MAX_CHARACTERS,
  TASTE_PREFERENCE_ID_PATTERN,
  TASTE_APPENDABLE_SIGNAL_KINDS,
} from "../../../shared/taste-profile/constants.js";
import { TasteApplicationOutcome, TasteConsumer } from "../../../shared/taste-profile/effect/types.js";
import { resolveTasteSubject } from "../../../shared/taste-profile/taste-subject.js";
import { TasteCategory, TasteDiscipline, TasteSignalKind, TasteSubject } from "../../../shared/taste-profile/types.js";

const isoDateTimeSchema = z.string().datetime({ offset: true });

// Codex strips every argument description past 5,000 bytes of a tool's input schema, so field descriptions stay
// minimal; the set tool's description carries the rest.

/** One signal a preference rests on. */
export const TasteEvidenceSchema = z.object({
  kind: z.nativeEnum(TasteSignalKind),
  excerpt: z
    .string()
    .trim()
    .min(1)
    .max(TASTE_EVIDENCE_EXCERPT_MAX_CHARACTERS)
    .describe("User's own words; uploaded after screening."),
  sourceRef: z.string().min(1).optional(),
  recordedAt: isoDateTimeSchema,
});

/** One instance that follows a preference and one that breaks it. */
export const TastePreferenceExamplesSchema = z.object({
  follows: z.string().trim().min(1).max(TASTE_EXAMPLE_MAX_CHARACTERS),
  breaks: z.string().trim().min(1).max(TASTE_EXAMPLE_MAX_CHARACTERS),
});

/** One supporting signal a context entry names. */
export const TasteSignalRefSchema = z.object({
  kind: z.nativeEnum(TasteSignalKind),
  recordedAt: isoDateTimeSchema,
  signalId: z.string().min(1).optional(),
});

const preferenceIdSchema = z.string().regex(TASTE_PREFERENCE_ID_PATTERN);

const customDisciplineIdSchema = z.string().regex(TASTE_CUSTOM_DISCIPLINE_ID_PATTERN);

/** A built-in discipline, or a custom discipline's `td_` id. */
export const TasteDisciplineIdSchema = z.union([z.nativeEnum(TasteDiscipline), customDisciplineIdSchema]);

/** One preference a build writes: its row, with its context entry's fields beside it. */
export const TastePreferenceSchema = z.object({
  id: preferenceIdSchema.optional().describe("Keep the stored id; omit for a new one."),
  subject: z
    .preprocess((subject) => (typeof subject === "string" ? resolveTasteSubject(subject) : subject), z.nativeEnum(TasteSubject))
    .describe("Product, Text or WayOfWorking; the former Writing reads as Text."),
  statement: z.string().trim().min(1).describe("Rule, keyword form."),
  appliesWhen: z.string().trim().min(1).describe("Scope, keyword form."),
  context: z.string().trim().min(1).optional().describe("Situation drawn from, prose."),
  evidence: z.array(TasteEvidenceSchema).max(TASTE_EVIDENCE_MAX_PER_PREFERENCE).default([]),
  signalRefs: z.array(TasteSignalRefSchema).optional(),
  examples: TastePreferenceExamplesSchema.optional(),
  category: z.nativeEnum(TasteCategory),
  discipline: TasteDisciplineIdSchema,
  signalCount: z.number().int().min(1).optional().describe("Seed restore only; a floor."),
  lastSeenAt: isoDateTimeSchema.optional().describe("Seed restore only; a floor."),
  firstSeenAt: isoDateTimeSchema.optional().describe("Seed restore only; a floor."),
});

/** A user-wide section, or a project's when it names projectId; no id repeats within it. */
export const TasteSectionSchema = z
  .object({
    projectId: z.string().min(1).optional().describe("Muggle Test project id; omit for the user-wide section."),
    preferences: z.array(TastePreferenceSchema),
  })
  .refine(
    (tasteSection) => {
      const sectionIds = tasteSection.preferences.flatMap((preference) => (preference.id === undefined ? [] : [preference.id]));
      return new Set(sectionIds).size === sectionIds.length;
    },
    { message: "Each preference id appears once per section; a merge keeps the older id and retires the other." },
  );

/** Input for muggle-local-taste-signal-append. */
export const TasteSignalAppendInputSchema = z.object({
  kind: z.enum(TASTE_APPENDABLE_SIGNAL_KINDS).describe("Flow the signal came from."),
  discipline: TasteDisciplineIdSchema.optional().describe(
    "What the signal is about; Code for how code is written, a custom discipline's td_ id for its work. Omitted counts as WebUi.",
  ),
  text: z.string().trim().min(1).describe("The user's own words, or the approved goal and criteria."),
  projectId: z.string().min(1).optional().describe("Muggle Test project the signal belongs to; omit when none."),
  classification: z.string().min(1).optional().describe("How the flow classified it, e.g. actionable or ambiguous."),
  sourceRef: z.string().min(1).optional().describe("Where it came from, e.g. a PR URL or run id."),
});

export type TasteSignalAppendInput = z.infer<typeof TasteSignalAppendInputSchema>;

/** Input for muggle-local-taste-signal-list. */
export const TasteSignalListInputSchema = z.object({
  projectId: z.string().min(1).optional().describe("Only signals for this project."),
  kind: z.nativeEnum(TasteSignalKind).optional().describe("Only signals of this kind."),
  limit: z.number().int().positive().optional().describe("Only the newest N signals."),
  offset: z.number().int().nonnegative().optional().describe("Skip this many of the newest first, to page back through older ones."),
  isNewOnly: z.boolean().optional().describe("Only signals no build has folded or set aside yet."),
});

export type TasteSignalListInput = z.infer<typeof TasteSignalListInputSchema>;

/** Input for muggle-local-taste-signal-clear. */
export const TasteSignalClearInputSchema = z.object({
  kind: z
    .enum([TasteSignalKind.ChatChoice, TasteSignalKind.ReviewComment])
    .describe("ChatChoice clears captured chat signals; ReviewComment clears only the collected review comments."),
});

export type TasteSignalClearInput = z.infer<typeof TasteSignalClearInputSchema>;

/** Input for muggle-local-taste-profile-get. */
export const TasteProfileGetInputSchema = z.object({
  disciplines: z
    .array(TasteDisciplineIdSchema)
    .min(1)
    .optional()
    .describe("Return only these disciplines' preferences plus General; omit for all. Never write a filtered profile back."),
  contextPreferenceIds: z
    .array(preferenceIdSchema)
    .min(1)
    .optional()
    .describe("Also return these rows' context entries: context, examples, evidence, signal references, absorbed rules."),
  isSignalsIncluded: z
    .boolean()
    .optional()
    .describe("With contextPreferenceIds, also the journaled signals each entry references."),
});

export type TasteProfileGetInput = z.infer<typeof TasteProfileGetInputSchema>;

/** Input for muggle-local-taste-profile-set. */
export const TasteProfileSetInputSchema = z
  .object({
    sections: z
      .array(TasteSectionSchema)
      .min(1)
      .describe("Each replaces the user-wide or a project's section; sections not named are kept."),
    retiredPreferenceIds: z
      .array(preferenceIdSchema)
      .optional()
      .describe("Stored preferences deleted or overturned; every other stored one is kept."),
    mergedPreferences: z
      .array(z.object({ preferenceId: preferenceIdSchema, intoPreferenceId: preferenceIdSchema }))
      .optional()
      .describe("Stored preferences converged into another, which keeps its id and counts a signal both cite once."),
    setAsideSignals: z
      .array(TasteSignalRefSchema)
      .optional()
      .describe("Signals read this build that carry no reusable taste."),
  })
  .refine(
    (sectionUpdate) => {
      const sectionKeys = sectionUpdate.sections.map((tasteSection) => tasteSection.projectId ?? "");
      return new Set(sectionKeys).size === sectionKeys.length;
    },
    { message: "Name each section once: one without projectId, at most one per projectId." },
  );

export type TasteProfileSetInput = z.infer<typeof TasteProfileSetInputSchema>;

/** Input for muggle-local-taste-profile-clear. */
export const TasteProfileClearInputSchema = z.object({
  projectId: z.string().min(1).optional().describe("Clear only this project's section; omit to clear the whole profile."),
});

export type TasteProfileClearInput = z.infer<typeof TasteProfileClearInputSchema>;

/** Input for muggle-local-taste-application-record. */
export const TasteApplicationRecordInputSchema = z.object({
  preferenceIds: z.array(preferenceIdSchema).min(1).describe("Ids of the preferences applied, from the local profile."),
  consumer: z
    .nativeEnum(TasteConsumer)
    .refine((consumer) => consumer !== TasteConsumer.ArtifactCheck, {
      message: "ArtifactCheck outcomes are recorded by the artifact check itself",
    })
    .describe("Who applied them."),
  outcome: z
    .nativeEnum(TasteApplicationOutcome)
    .describe("Applied for a consumer that only steers; Held, Violated or NotObservable for one that judges its output."),
  ref: z.string().min(1).optional().describe("The work they were applied to, e.g. a PR URL, branch or file."),
});

export type TasteApplicationRecordInput = z.infer<typeof TasteApplicationRecordInputSchema>;

/** One preference's result in a comparison run. */
export const TasteComparisonResultSchema = z
  .object({
    preferenceId: preferenceIdSchema,
    discipline: TasteDisciplineIdSchema,
    situationCount: z.number().int().min(1).describe("Situations the judge found it applicable to."),
    withProfileFollowedCount: z.number().int().min(0),
    withoutProfileFollowedCount: z.number().int().min(0),
  })
  .refine(
    (comparisonResult) =>
      comparisonResult.withProfileFollowedCount <= comparisonResult.situationCount &&
      comparisonResult.withoutProfileFollowedCount <= comparisonResult.situationCount,
    { message: "A followed count cannot exceed situationCount." },
  );

/** Input for muggle-local-taste-comparison-record. */
export const TasteComparisonRecordInputSchema = z.object({
  reportPath: z.string().min(1).describe("Absolute path of the dated report this comparison wrote."),
  comparedAt: isoDateTimeSchema.optional().describe("When the comparison ran; defaults to now."),
  results: z.array(TasteComparisonResultSchema).min(1),
});

export type TasteComparisonRecordInput = z.infer<typeof TasteComparisonRecordInputSchema>;

const customDisciplineNameSchema = z.string().trim().min(1).max(TASTE_CUSTOM_DISCIPLINE_NAME_MAX_CHARACTERS);

const customDisciplineCoversLineSchema = z.string().trim().min(1).max(TASTE_CUSTOM_DISCIPLINE_COVERS_LINE_MAX_CHARACTERS);

/** Input for muggle-local-taste-discipline-list. */
export const TasteDisciplineListInputSchema = z.object({});

export type TasteDisciplineListInput = z.infer<typeof TasteDisciplineListInputSchema>;

/** Input for muggle-local-taste-discipline-create. */
export const TasteDisciplineCreateInputSchema = z.object({
  name: customDisciplineNameSchema.describe('What the user calls the work, e.g. "Slide decks".'),
  coversLine: customDisciplineCoversLineSchema.describe("What the work is about, e.g. layout, text density, chart style."),
});

export type TasteDisciplineCreateInput = z.infer<typeof TasteDisciplineCreateInputSchema>;

/** Input for muggle-local-taste-discipline-rename. */
export const TasteDisciplineRenameInputSchema = z
  .object({
    disciplineId: customDisciplineIdSchema.describe("The custom discipline's td_ id."),
    name: customDisciplineNameSchema.optional().describe("New name; omit to keep it."),
    coversLine: customDisciplineCoversLineSchema.optional().describe("New covers line; omit to keep it."),
  })
  .refine((disciplineEdit) => disciplineEdit.name !== undefined || disciplineEdit.coversLine !== undefined, {
    message: "Name a new name, a new covers line, or both.",
  });

export type TasteDisciplineRenameInput = z.infer<typeof TasteDisciplineRenameInputSchema>;

/** Input for muggle-local-taste-discipline-delete. */
export const TasteDisciplineDeleteInputSchema = z.object({
  disciplineId: customDisciplineIdSchema.describe("The custom discipline's td_ id."),
});

export type TasteDisciplineDeleteInput = z.infer<typeof TasteDisciplineDeleteInputSchema>;
