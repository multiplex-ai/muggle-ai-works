/**
 * Uploads the local taste profile after the consent gate and the secret screen.
 */

import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import { resolvePreferences } from "../../../shared/preferences-service.js";
import { PreferenceKey } from "../../../shared/preferences-types.js";
import {
  describeBudgetViolations,
  describeShrunkTasteSections,
  findOverBudgetSections,
  findShrunkTasteSections,
  findNamedSectionContext,
  isIsoTime,
  isTasteChatUploadAllowed,
  isTasteCustomDisciplineId,
  isTasteProfileEmpty,
  listLocalTasteCustomDisciplines,
  listNamedTasteSections,
  readLocalJoinedTasteProfile,
  readStoredTaste,
  recordTasteProfileUploadAndRender,
  removeProfileDisciplinePreferences,
  resolveTasteDisciplineLabel,
  resolveTasteProfileUploadDecision,
  screenTasteCustomDisciplines,
  screenTasteProfile,
  TASTE_LATER_DISCIPLINES,
  TASTE_LEGACY_SIZE_FALLBACK_STEPS,
  TASTE_SECTION_CHARACTER_BUDGET,
  TASTE_UPLOAD_SHRINK_THRESHOLD,
  TasteProfileUploadDecision,
  TasteSubject,
  toLegacyTasteSubject,
  type ITasteAbsorbedPreference,
  type ITasteCustomDiscipline,
  type ITasteLegacySizeFallbackStep,
  type ITasteProfile,
  type ITasteProfileSectionUpdate,
  type ITasteSection,
  type ITasteUploadedPreference,
  type TasteDisciplineId,
} from "../../../shared/taste-profile/index.js";
import { GatewayError } from "../../e2e/types.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import {
  TASTE_PROFILE_INVALID_STATUS_CODE,
  TASTE_REJECTED_DISCIPLINE_PATTERN,
  TASTE_REJECTED_SIZE_PATTERN,
  TASTE_REJECTED_SUBJECT_PATTERN,
} from "./taste-profile-upload-constants.js";
import {
  TasteProfileUploadOutcome,
  type ITasteProfilePutOutcome,
  type ITasteProfileUploadBody,
  type ITasteProfileUploadRequest,
  type ITasteProfileUploadResult,
} from "./taste-profile-upload-types.js";
import { TASTE_PROFILE_PATH } from "./upstream-route-constants.js";

function toSectionUpdate<TPreference>(tasteProfile: ITasteProfile<TPreference>): ITasteProfileSectionUpdate<TPreference> {
  return {
    ...(tasteProfile.userSection ? { userSection: tasteProfile.userSection } : {}),
    ...(Object.keys(tasteProfile.projectSections).length > 0 ? { projectSections: tasteProfile.projectSections } : {}),
  };
}

function parseServerTasteSection(serverSection: unknown): ITasteSection<ITasteUploadedPreference> | null {
  if (typeof serverSection !== "object" || serverSection === null) {
    return null;
  }
  const serverPreferences = (serverSection as { preferences?: unknown }).preferences;
  if (!Array.isArray(serverPreferences)) {
    return null;
  }
  const comparablePreferences = serverPreferences.filter(
    (serverPreference): serverPreference is ITasteUploadedPreference =>
      typeof serverPreference === "object" &&
      serverPreference !== null &&
      typeof (serverPreference as ITasteUploadedPreference).statement === "string" &&
      typeof (serverPreference as ITasteUploadedPreference).signalCount === "number",
  );
  const serverUploadedAt = (serverSection as ITasteSection<ITasteUploadedPreference>).uploadedAt;
  return {
    preferences: comparablePreferences,
    distilledAt: String((serverSection as ITasteSection<ITasteUploadedPreference>).distilledAt ?? ""),
    ...(isIsoTime(serverUploadedAt) ? { uploadedAt: serverUploadedAt } : {}),
  };
}

// Only the counts, ids and statements are compared, so a server shape this client does not know still compares.
function parseServerTasteProfile(serverData: unknown): ITasteProfile<ITasteUploadedPreference> {
  const serverRecord = typeof serverData === "object" && serverData !== null ? (serverData as Record<string, unknown>) : {};
  const serverProjectSections =
    typeof serverRecord.projectSections === "object" && serverRecord.projectSections !== null
      ? (serverRecord.projectSections as Record<string, unknown>)
      : {};
  return {
    userSection: parseServerTasteSection(serverRecord.userSection),
    projectSections: Object.fromEntries(
      Object.entries(serverProjectSections).flatMap(([projectId, serverSection]) => {
        const parsedSection = parseServerTasteSection(serverSection);
        return parsedSection === null ? [] : [[projectId, parsedSection]];
      }),
    ),
  };
}

// A backend that predates receipt times returns none, and the upload state then keeps this machine's time.
function listServerUploadedAtBySection(remoteProfile: unknown): Record<string, string> {
  return Object.fromEntries(
    listNamedTasteSections(parseServerTasteProfile(remoteProfile)).flatMap(([sectionName, serverSection]) =>
      serverSection.uploadedAt === undefined ? [] : [[sectionName, serverSection.uploadedAt]],
    ),
  );
}

async function getServerTasteProfileAsync(correlationId: string): Promise<ITasteProfile<ITasteUploadedPreference>> {
  const credentials = await getCallerCredentialsAsync();
  const upstreamResponse = await getPromptServiceClient().execute(
    { method: "GET", path: TASTE_PROFILE_PATH },
    credentials,
    correlationId,
  );
  return parseServerTasteProfile(upstreamResponse.data);
}

// The backend names only the first invalid field, so the refused discipline is read off the preference it points at.
// A later built-in or a custom discipline is held back; any other refusal is a real error.
function findRefusedLaterDiscipline(
  error: unknown,
  sentProfile: ITasteProfile<ITasteUploadedPreference>,
): TasteDisciplineId | undefined {
  if (!(error instanceof GatewayError) || error.statusCode !== TASTE_PROFILE_INVALID_STATUS_CODE) {
    return undefined;
  }
  const refusedFieldMatch = TASTE_REJECTED_DISCIPLINE_PATTERN.exec(error.message);
  if (!refusedFieldMatch) {
    return undefined;
  }
  const [, refusedProjectId, refusedPreferenceIndex] = refusedFieldMatch;
  const refusedSection =
    refusedProjectId === undefined ? sentProfile.userSection : sentProfile.projectSections[refusedProjectId];
  const refusedDiscipline = refusedSection?.preferences[Number(refusedPreferenceIndex)]?.discipline;
  const isHeldBackable =
    refusedDiscipline !== undefined &&
    ((TASTE_LATER_DISCIPLINES as readonly string[]).includes(refusedDiscipline) || isTasteCustomDisciplineId(refusedDiscipline));
  return isHeldBackable ? refusedDiscipline : undefined;
}

// A backend from before the rename knows Text only by its former name; any other subject refusal is a real error.
function isTextSubjectRefused(error: unknown, sentProfile: ITasteProfile<ITasteUploadedPreference>): boolean {
  if (!(error instanceof GatewayError) || error.statusCode !== TASTE_PROFILE_INVALID_STATUS_CODE) {
    return false;
  }
  const refusedFieldMatch = TASTE_REJECTED_SUBJECT_PATTERN.exec(error.message);
  if (!refusedFieldMatch) {
    return false;
  }
  const [, refusedProjectId, refusedPreferenceIndex] = refusedFieldMatch;
  const refusedSection =
    refusedProjectId === undefined ? sentProfile.userSection : sentProfile.projectSections[refusedProjectId];
  return refusedSection?.preferences[Number(refusedPreferenceIndex)]?.subject === TasteSubject.Text;
}

function toLegacySubjectSection(
  screenedSection: ITasteSection<ITasteUploadedPreference>,
): ITasteSection<ITasteUploadedPreference> {
  return {
    ...screenedSection,
    preferences: screenedSection.preferences.map((preference) =>
      preference.subject === TasteSubject.Text ? { ...preference, subject: toLegacyTasteSubject(preference.subject) } : preference,
    ),
  };
}

// The local profile keeps Text; only the resend carries the former name.
function toLegacySubjectProfile(
  screenedProfile: ITasteProfile<ITasteUploadedPreference>,
): ITasteProfile<ITasteUploadedPreference> {
  return {
    userSection: screenedProfile.userSection ? toLegacySubjectSection(screenedProfile.userSection) : null,
    projectSections: Object.fromEntries(
      Object.entries(screenedProfile.projectSections).map(([projectId, projectSection]) => [
        projectId,
        toLegacySubjectSection(projectSection),
      ]),
    ),
  };
}

function isRefusedForSize(error: unknown): boolean {
  return (
    error instanceof GatewayError &&
    error.statusCode === TASTE_PROFILE_INVALID_STATUS_CODE &&
    TASTE_REJECTED_SIZE_PATTERN.test(error.message)
  );
}

function reduceUploadedSection(
  screenedSection: ITasteSection<ITasteUploadedPreference>,
  fallbackStep: ITasteLegacySizeFallbackStep,
): ITasteSection<ITasteUploadedPreference> {
  return {
    ...screenedSection,
    preferences: screenedSection.preferences.map(({ examples: examples, ...preferenceFields }) => ({
      ...preferenceFields,
      ...(fallbackStep.isExamplesKept && examples !== undefined ? { examples: examples } : {}),
      evidence: preferenceFields.evidence.slice(0, fallbackStep.evidencePerPreference),
    })),
  };
}

// A backend that still counts evidence and examples against the allowance refuses a full section for size; the next
// step sends less of them. The local profile is untouched.
function reduceUploadedProfile(
  screenedProfile: ITasteProfile<ITasteUploadedPreference>,
  fallbackStep: ITasteLegacySizeFallbackStep,
): ITasteProfile<ITasteUploadedPreference> {
  return {
    userSection: screenedProfile.userSection ? reduceUploadedSection(screenedProfile.userSection, fallbackStep) : null,
    projectSections: Object.fromEntries(
      Object.entries(screenedProfile.projectSections).map(([projectId, projectSection]) => [
        projectId,
        reduceUploadedSection(projectSection, fallbackStep),
      ]),
    ),
  };
}

// A backend older than a later discipline refuses the whole body, so it is sent again without that discipline,
// once per discipline it refuses; one that refuses for size gets each smaller fallback in turn, and one that refuses the
// Text subject gets it under its former name.
async function putTasteProfileAsync(
  screenedProfile: ITasteProfile<ITasteUploadedPreference>,
  screenedDisciplines: readonly ITasteCustomDiscipline[],
  correlationId: string,
): Promise<ITasteProfilePutOutcome> {
  const credentials = await getCallerCredentialsAsync();
  const heldBackDisciplines: TasteDisciplineId[] = [];
  let sentProfile = screenedProfile;
  let sizeFallbackIndex = 0;
  for (;;) {
    // Sent even when empty, so deleting the last custom discipline also removes its definition from the server.
    const sectionUpdate: ITasteProfileUploadBody = {
      ...toSectionUpdate(sentProfile),
      customDisciplines: [...screenedDisciplines],
    };
    try {
      const upstreamResponse = await getPromptServiceClient().execute(
        { method: "PUT", path: TASTE_PROFILE_PATH, body: sectionUpdate },
        credentials,
        correlationId,
      );
      return { sentSections: sectionUpdate, heldBackDisciplines: heldBackDisciplines, remoteProfile: upstreamResponse.data };
    } catch (error) {
      if (isRefusedForSize(error) && sizeFallbackIndex < TASTE_LEGACY_SIZE_FALLBACK_STEPS.length) {
        sentProfile = reduceUploadedProfile(sentProfile, TASTE_LEGACY_SIZE_FALLBACK_STEPS[sizeFallbackIndex]);
        sizeFallbackIndex += 1;
        continue;
      }
      if (isTextSubjectRefused(error, sentProfile)) {
        sentProfile = toLegacySubjectProfile(sentProfile);
        continue;
      }
      const refusedDiscipline = findRefusedLaterDiscipline(error, sentProfile);
      if (refusedDiscipline === undefined) {
        throw error;
      }
      heldBackDisciplines.push(refusedDiscipline);
      sentProfile = removeProfileDisciplinePreferences(sentProfile, [refusedDiscipline]);
    }
  }
}

// The rows the upload sends carry on whatever they absorbed, so the shrink guard reads each sent row's entry.
function listAbsorbedBySection(
  screenedProfile: ITasteProfile<ITasteUploadedPreference>,
  dataDirOverride: string | undefined,
): Map<string, ITasteAbsorbedPreference[]> {
  const tasteContext = readStoredTaste(dataDirOverride).tasteContext;
  return new Map(
    listNamedTasteSections(screenedProfile).map(([sectionName, screenedSection]) => {
      const sectionContext = findNamedSectionContext(tasteContext, sectionName);
      return [
        sectionName,
        screenedSection.preferences.flatMap((preference) =>
          preference.id === undefined ? [] : (sectionContext[preference.id]?.absorbed ?? []),
        ),
      ];
    }),
  );
}

// A server preference in a custom discipline the user deleted here leaves by their own request, so it never holds the upload.
function removeDeletedCustomDisciplines(
  serverProfile: ITasteProfile<ITasteUploadedPreference>,
  customDisciplines: readonly ITasteCustomDiscipline[],
): ITasteProfile<ITasteUploadedPreference> {
  const definedIds = new Set(customDisciplines.map((customDiscipline) => customDiscipline.id));
  const deletedIds = [
    ...new Set(
      listNamedTasteSections(serverProfile).flatMap(([, serverSection]) =>
        serverSection.preferences
          .map((serverPreference) => serverPreference.discipline)
          .filter(
            (disciplineId) => typeof disciplineId === "string" && isTasteCustomDisciplineId(disciplineId) && !definedIds.has(disciplineId),
          ),
      ),
    ),
  ];
  return deletedIds.length === 0 ? serverProfile : removeProfileDisciplinePreferences(serverProfile, deletedIds);
}

function describeUploadMessage(
  heldBackDisciplines: readonly TasteDisciplineId[],
  customDisciplines: readonly ITasteCustomDiscipline[],
): string {
  if (heldBackDisciplines.length === 0) {
    const withheldLabels = customDisciplines.length === 0 ? "Code and Email" : "Code, Email and custom-discipline";
    return `Uploaded the screened taste profile. Muggle Test runs now use its product taste as guidance; ${withheldLabels} taste are stored with it but never served to runs.`;
  }
  const heldBackLabels = heldBackDisciplines
    .map((discipline) => resolveTasteDisciplineLabel(discipline, customDisciplines))
    .join(" and ");
  return `Uploaded the screened taste profile without ${heldBackLabels} taste: the server does not accept it yet, so it stayed on this machine. Muggle Test runs use the rest as guidance.`;
}

/**
 * Read the local profile, apply the `tasteProfileUpload` gate, screen it with each row's examples and evidence resolved
 * from its context entry, and PUT every section it holds. Way-of-working preferences stay on the machine, and
 * chat-derived ones too unless `tasteChatUpload` is `always`. An upload that would drop more than a quarter of a
 * section's preferences or supporting signals against the server copy is held, unless the user confirmed it; a server
 * preference a sent row absorbed counts as carried on. A backend that still counts evidence and examples against the
 * allowance gets one excerpt per row, then no examples. A successful upload records each section's upload state and
 * re-renders `profile.md`. Every custom discipline definition goes with the sections, screened as preferences are; a
 * server preference in a custom discipline deleted here counts as confirmed by the deletion, so it never holds the
 * upload. A backend that does not accept a later discipline (Code, Email) or a custom one gets everything else, and
 * `heldBackDisciplines` names what stayed.
 * @param uploadRequest - Consent for this upload, the correlation id, and an optional data dir.
 * @returns The outcome; only `uploaded` means anything left the machine.
 * @throws GatewayError when the backend call fails.
 */
export async function uploadTasteProfileAsync(
  uploadRequest: ITasteProfileUploadRequest,
): Promise<ITasteProfileUploadResult> {
  const localProfile = readLocalJoinedTasteProfile(uploadRequest.dataDirOverride);
  if (isTasteProfileEmpty(localProfile)) {
    return {
      outcome: TasteProfileUploadOutcome.NothingToUpload,
      message: "The local taste profile is empty. Build it with /muggle-taste-profile first.",
    };
  }

  const resolvedPreferences = resolvePreferences(uploadRequest.dataDirOverride);
  const uploadDecision = resolveTasteProfileUploadDecision(
    resolvedPreferences[PreferenceKey.TasteProfileUpload],
    uploadRequest.hasUserApprovedThisUpload,
  );
  if (uploadDecision === TasteProfileUploadDecision.Refuse) {
    return {
      outcome: TasteProfileUploadOutcome.Refused,
      message: "tasteProfileUpload is set to never, so the profile stays on this machine. Change: /muggle-preferences tasteProfileUpload.",
    };
  }

  const screenResult = screenTasteProfile(
    localProfile,
    isTasteChatUploadAllowed(resolvedPreferences[PreferenceKey.TasteChatUpload]),
  );
  const customDisciplines = listLocalTasteCustomDisciplines(uploadRequest.dataDirOverride);
  const disciplineScreen = screenTasteCustomDisciplines(customDisciplines);
  if (uploadDecision === TasteProfileUploadDecision.NeedsConsent) {
    return {
      outcome: TasteProfileUploadOutcome.NeedsConsent,
      message: "tasteProfileUpload is set to ask. Run its picker, then call again with hasUserApprovedThisUpload: true if the user agreed.",
      redactionCount: screenResult.redactionCount,
      keptLocalPreferenceCount: screenResult.keptLocalPreferenceCount,
      keptLocalChatPreferenceCount: screenResult.keptLocalChatPreferenceCount,
      screenedProfile: screenResult.screenedProfile,
    };
  }

  const overBudgetSections = findOverBudgetSections(toSectionUpdate(screenResult.screenedProfile));
  if (overBudgetSections.length > 0) {
    return {
      outcome: TasteProfileUploadOutcome.OverBudget,
      message: `Over the ${TASTE_SECTION_CHARACTER_BUDGET.toLocaleString("en-US")}-character allowance: ${describeBudgetViolations(overBudgetSections)}. Rebuild them shorter, then upload again.`,
      redactionCount: screenResult.redactionCount,
      overBudgetSections: overBudgetSections,
    };
  }

  if (uploadRequest.hasUserConfirmedShrink !== true) {
    const serverProfile = removeDeletedCustomDisciplines(
      await getServerTasteProfileAsync(uploadRequest.correlationId),
      customDisciplines,
    );
    const shrunkSections = findShrunkTasteSections(
      screenResult.screenedProfile,
      serverProfile,
      listAbsorbedBySection(screenResult.screenedProfile, uploadRequest.dataDirOverride),
    );
    if (shrunkSections.length > 0) {
      return {
        outcome: TasteProfileUploadOutcome.HeldShrink,
        message: `Held on this machine: the upload would drop more than ${TASTE_UPLOAD_SHRINK_THRESHOLD * 100}% of what the server holds (${describeShrunkTasteSections(shrunkSections)}). Show the user the dropped statements; upload again with hasUserConfirmedShrink: true only if they agree.`,
        redactionCount: screenResult.redactionCount,
        keptLocalPreferenceCount: screenResult.keptLocalPreferenceCount,
        keptLocalChatPreferenceCount: screenResult.keptLocalChatPreferenceCount,
        shrunkSections: shrunkSections,
      };
    }
  }

  const putOutcome = await putTasteProfileAsync(
    screenResult.screenedProfile,
    disciplineScreen.screenedDisciplines,
    uploadRequest.correlationId,
  );
  recordTasteProfileUploadAndRender(
    screenResult.screenedProfile,
    new Date().toISOString(),
    uploadRequest.dataDirOverride,
    putOutcome.heldBackDisciplines,
    listServerUploadedAtBySection(putOutcome.remoteProfile),
  );

  return {
    outcome: TasteProfileUploadOutcome.Uploaded,
    message: describeUploadMessage(putOutcome.heldBackDisciplines, customDisciplines),
    redactionCount: screenResult.redactionCount + disciplineScreen.redactionCount,
    keptLocalPreferenceCount: screenResult.keptLocalPreferenceCount,
    keptLocalChatPreferenceCount: screenResult.keptLocalChatPreferenceCount,
    heldBackDisciplines: putOutcome.heldBackDisciplines,
    hasUploadedUserSection: putOutcome.sentSections.userSection !== undefined,
    uploadedProjectIds: Object.keys(putOutcome.sentSections.projectSections ?? {}),
    remoteProfile: putOutcome.remoteProfile,
  };
}
