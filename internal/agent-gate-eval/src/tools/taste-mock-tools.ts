/**
 * Mock taste tools for the agents that build and measure the taste profile.
 * Each takes the real tool's input schema, so a field the real tool would strip
 * or refuse is stripped or refused here too, and signal reads page with the real
 * tool's own paging. Writes are canned: what a write carried is read off the trace.
 */

import {
  TasteComparisonRecordInputSchema,
  TasteProfileGetInputSchema,
  TasteProfileSetInputSchema,
  TasteSignalListInputSchema,
} from "../../../../packages/mcps/src/mcp/local/contracts/taste-profile-schemas.js";
import { TasteProfileUploadInputSchema } from "../../../../packages/mcps/src/mcp/e2e/contracts/taste-profile-schemas.js";
import { selectTasteSignalPage } from "../../../../packages/mcps/src/shared/taste-profile/taste-signal-journal.js";
import type { ITasteSignal } from "../../../../packages/mcps/src/shared/taste-profile/types.js";
import type { Fixtures } from "../../../skill-gate-eval/src/types.js";
import {
  DEFAULT_TASTE_COMPARISON_RESULT,
  DEFAULT_TASTE_UPLOAD_RESULT,
  EMPTY_TASTE_PROFILE,
  TASTE_FIXTURE_SLOT_PREFIX,
} from "../constants.js";
import type { InputAwareMockToolSpec } from "../types.js";

/** The `tasteContextEntries` slot narrowed to the requested preferences, as the real get tool returns only those asked for. */
function requestedContextEntries(contextEntries: unknown, preferenceIds: unknown): Record<string, Record<string, unknown>> {
  const requestedIds = new Set(Array.isArray(preferenceIds) ? preferenceIds : []);
  const entriesBySection = Object.entries((contextEntries ?? {}) as Record<string, Record<string, unknown>>);
  return Object.fromEntries(
    entriesBySection.map(([sectionName, entriesById]) => [
      sectionName,
      Object.fromEntries(Object.entries(entriesById).filter(([preferenceId]) => requestedIds.has(preferenceId))),
    ]),
  );
}

/**
 * The taste tools for one run, or none when the scenario declares no `taste*` slot.
 *
 * Slots: `tasteProfile` (the get tool's reply), `tasteContextEntries` (by section, then preference id),
 * `tasteSignals` (the whole journal), `tasteNewSignals` (what `isNewOnly` reads; unset, the whole journal),
 * `tasteProfileWrite` (the set tool's reply), `tasteUpload` and `tasteComparison`.
 */
export function tasteMockToolSpecs(fixtures: Fixtures): InputAwareMockToolSpec[] {
  if (!Object.keys(fixtures).some((slot) => slot.startsWith(TASTE_FIXTURE_SLOT_PREFIX))) return [];
  const tasteProfile = fixtures.tasteProfile ?? EMPTY_TASTE_PROFILE;
  const journal = (fixtures.tasteSignals ?? []) as ITasteSignal[];
  const newSignals = (fixtures.tasteNewSignals ?? journal) as ITasteSignal[];
  return [
    {
      name: "muggle-local-taste-profile-get",
      description:
        "Get the local taste profile's rows, character counts, upload status and effect summary; contextPreferenceIds adds those rows' context entries (mock).",
      shape: TasteProfileGetInputSchema.shape,
      reply: (input) =>
        input.contextPreferenceIds === undefined
          ? tasteProfile
          : {
              ...(tasteProfile as Record<string, unknown>),
              contextEntries: requestedContextEntries(fixtures.tasteContextEntries, input.contextPreferenceIds),
            },
    },
    {
      name: "muggle-local-taste-signal-list",
      description:
        "List taste signals from the local journal, oldest first; limit keeps the newest N, offset skips that many of the newest, isNewOnly keeps those no build has accounted for. Returns { count, signals } (mock).",
      shape: TasteSignalListInputSchema.shape,
      reply: (input) => {
        const signalPage = selectTasteSignalPage(input.isNewOnly === true ? newSignals : journal, input);
        return { count: signalPage.length, signals: signalPage };
      },
    },
    {
      name: "muggle-local-taste-profile-set",
      description:
        "Fold distilled sections into the local taste profile. A stored preference left out is kept; retiredPreferenceIds and mergedPreferences remove one; setAsideSignals names signals with no reusable taste. Returns the profile plus convergences, or a refusal with error WORDING, MISSING_SUBJECT, UNKNOWN_SIGNAL, FOLD_REFUSED or OVER_BUDGET and nothing written (mock).",
      shape: TasteProfileSetInputSchema.shape,
      reply: () => fixtures.tasteProfileWrite ?? { ...(tasteProfile as Record<string, unknown>), convergences: [] },
    },
    {
      name: "muggle-local-taste-comparison-record",
      description: "Record a taste comparison's per-preference results and its report path (mock).",
      shape: TasteComparisonRecordInputSchema.shape,
      reply: () => fixtures.tasteComparison ?? DEFAULT_TASTE_COMPARISON_RESULT,
    },
    {
      name: "muggle-remote-taste-profile-upload",
      description: "Upload the screened local taste profile. Returns { outcome, message, ... } (mock — nothing is sent).",
      shape: TasteProfileUploadInputSchema.shape,
      reply: () => fixtures.tasteUpload ?? DEFAULT_TASTE_UPLOAD_RESULT,
    },
  ];
}
