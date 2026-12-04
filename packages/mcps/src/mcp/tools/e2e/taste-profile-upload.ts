/**
 * Uploads the local taste profile after the consent gate and the secret screen.
 */

import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import { resolvePreferences } from "../../../shared/preferences-service.js";
import { PreferenceKey } from "../../../shared/preferences-types.js";
import {
  describeBudgetViolations,
  findOverBudgetSections,
  hasCodePreferences,
  isTasteProfileEmpty,
  listNamedTasteSections,
  readLocalTasteProfile,
  recordTasteProfileUploadAndRender,
  removeProfileCodePreferences,
  resolveTasteProfileUploadDecision,
  screenTasteProfile,
  TASTE_SECTION_CHARACTER_BUDGET,
  TasteProfileUploadDecision,
  type ITasteProfile,
  type ITasteProfileSectionUpdate,
} from "../../../shared/taste-profile/index.js";
import { GatewayError } from "../../e2e/types.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import { TASTE_PROFILE_INVALID_STATUS_CODE, TASTE_REJECTED_DISCIPLINE_PATTERN } from "./taste-profile-upload-constants.js";
import {
  TasteProfileUploadOutcome,
  type ITasteProfilePutOutcome,
  type ITasteProfileUploadRequest,
  type ITasteProfileUploadResult,
} from "./taste-profile-upload-types.js";
import { TASTE_PROFILE_PATH } from "./upstream-route-constants.js";

function toSectionUpdate(tasteProfile: ITasteProfile): ITasteProfileSectionUpdate {
  return {
    ...(tasteProfile.userSection ? { userSection: tasteProfile.userSection } : {}),
    ...(Object.keys(tasteProfile.projectSections).length > 0 ? { projectSections: tasteProfile.projectSections } : {}),
  };
}

function isDisciplineRefusal(error: unknown): boolean {
  return (
    error instanceof GatewayError &&
    error.statusCode === TASTE_PROFILE_INVALID_STATUS_CODE &&
    TASTE_REJECTED_DISCIPLINE_PATTERN.test(error.message)
  );
}

// A backend that predates the Code discipline refuses the whole body, so the rest is sent again without it.
async function putTasteProfileAsync(
  screenedProfile: ITasteProfile,
  correlationId: string,
): Promise<ITasteProfilePutOutcome> {
  const credentials = await getCallerCredentialsAsync();
  const putSectionsAsync = async (
    sectionUpdate: ITasteProfileSectionUpdate,
    isCodeHeldBack: boolean,
  ): Promise<ITasteProfilePutOutcome> => {
    const upstreamResponse = await getPromptServiceClient().execute(
      { method: "PUT", path: TASTE_PROFILE_PATH, body: sectionUpdate },
      credentials,
      correlationId,
    );
    return { sentSections: sectionUpdate, isCodeHeldBack: isCodeHeldBack, remoteProfile: upstreamResponse.data };
  };

  try {
    return await putSectionsAsync(toSectionUpdate(screenedProfile), false);
  } catch (error) {
    const isHoldingCode = listNamedTasteSections(screenedProfile).some(([, tasteSection]) =>
      hasCodePreferences(tasteSection),
    );
    if (!isHoldingCode || !isDisciplineRefusal(error)) {
      throw error;
    }
    return putSectionsAsync(toSectionUpdate(removeProfileCodePreferences(screenedProfile)), true);
  }
}

/**
 * Read the local profile, apply the `tasteProfileUpload` gate, screen it and PUT every section it holds.
 * A successful upload records each section's upload state and re-renders `profile.md`. A backend that does
 * not accept the Code discipline gets everything else, and `isCodeHeldBack` is true.
 * @param uploadRequest - Consent for this upload, the correlation id, and an optional data dir.
 * @returns The outcome; only `uploaded` means anything left the machine.
 * @throws GatewayError when the backend call fails.
 */
export async function uploadTasteProfileAsync(
  uploadRequest: ITasteProfileUploadRequest,
): Promise<ITasteProfileUploadResult> {
  const localProfile = readLocalTasteProfile(uploadRequest.dataDirOverride);
  if (isTasteProfileEmpty(localProfile)) {
    return {
      outcome: TasteProfileUploadOutcome.NothingToUpload,
      message: "The local taste profile is empty. Build it with /muggle-taste-profile first.",
    };
  }

  const uploadPreference = resolvePreferences(uploadRequest.dataDirOverride)[PreferenceKey.TasteProfileUpload];
  const uploadDecision = resolveTasteProfileUploadDecision(uploadPreference, uploadRequest.hasUserApprovedThisUpload);
  if (uploadDecision === TasteProfileUploadDecision.Refuse) {
    return {
      outcome: TasteProfileUploadOutcome.Refused,
      message: "tasteProfileUpload is set to never, so the profile stays on this machine. Change: /muggle-preferences tasteProfileUpload.",
    };
  }

  const screenResult = screenTasteProfile(localProfile);
  if (uploadDecision === TasteProfileUploadDecision.NeedsConsent) {
    return {
      outcome: TasteProfileUploadOutcome.NeedsConsent,
      message: "tasteProfileUpload is set to ask. Run its picker, then call again with hasUserApprovedThisUpload: true if the user agreed.",
      redactionCount: screenResult.redactionCount,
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

  const putOutcome = await putTasteProfileAsync(screenResult.screenedProfile, uploadRequest.correlationId);
  recordTasteProfileUploadAndRender(
    screenResult.screenedProfile,
    new Date().toISOString(),
    uploadRequest.dataDirOverride,
    putOutcome.isCodeHeldBack,
  );

  return {
    outcome: TasteProfileUploadOutcome.Uploaded,
    message: putOutcome.isCodeHeldBack
      ? "Uploaded the screened taste profile without Code taste: the server does not accept it yet, so Code taste stayed on this machine. Muggle Test runs use the rest as guidance."
      : "Uploaded the screened taste profile. Muggle Test runs now use its product taste as guidance; Code taste is stored with it.",
    redactionCount: screenResult.redactionCount,
    isCodeHeldBack: putOutcome.isCodeHeldBack,
    hasUploadedUserSection: putOutcome.sentSections.userSection !== undefined,
    uploadedProjectIds: Object.keys(putOutcome.sentSections.projectSections ?? {}),
    remoteProfile: putOutcome.remoteProfile,
  };
}
