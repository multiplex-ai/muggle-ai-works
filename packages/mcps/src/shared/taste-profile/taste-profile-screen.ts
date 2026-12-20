/**
 * Screens a taste profile before it leaves the machine: drops the preferences that stay local, resolves each uploaded
 * row's examples and evidence from its context entry, redacts secrets, emails and credentials, masks profanity, and
 * sends only the fields the backend stores.
 */

import {
  TASTE_EVIDENCE_MAX_PER_PREFERENCE,
  TASTE_LOCAL_ONLY_SUBJECTS,
  TASTE_PROFANITY_MASK_CHARACTER,
  TASTE_PROFANITY_PATTERN,
  TASTE_REDACTION_MARKER,
  TASTE_REDACTION_PATTERNS,
} from "./constants.js";
import type {
  ITasteCustomDiscipline,
  ITasteCustomDisciplineScreenResult,
  ITasteJoinedPreference,
  ITastePreferenceRow,
  ITasteProfile,
  ITasteProfileScreenResult,
  ITasteSection,
  ITasteSectionScreenResult,
  ITasteTextRedaction,
  ITasteUploadedPreference,
} from "./types.js";

/**
 * Redact every secret, email and credential span in one text.
 * @param unscreenedText - The text to screen.
 * @param extraPatterns - Further global patterns to redact after the shared ones.
 * @returns The screened text and how many spans were redacted.
 */
export function redactTasteText(unscreenedText: string, extraPatterns: readonly RegExp[] = []): ITasteTextRedaction {
  let redactedText = unscreenedText;
  let redactionCount = 0;
  for (const redactionPattern of [...TASTE_REDACTION_PATTERNS, ...extraPatterns]) {
    redactedText = redactedText.replace(redactionPattern, () => {
      redactionCount += 1;
      return TASTE_REDACTION_MARKER;
    });
  }
  return { redactedText: redactedText, redactionCount: redactionCount };
}

// The mask keeps the word's length, so a masked excerpt never outgrows the limits the backend enforces.
function maskProfanity(unmaskedText: string): ITasteTextRedaction {
  let redactionCount = 0;
  const redactedText = unmaskedText.replace(TASTE_PROFANITY_PATTERN, (profaneWord) => {
    redactionCount += 1;
    return profaneWord[0] + TASTE_PROFANITY_MASK_CHARACTER.repeat(profaneWord.length - 1);
  });
  return { redactedText: redactedText, redactionCount: redactionCount };
}

function isLocalOnlyTasteSubject(row: Pick<ITastePreferenceRow, "subject">): boolean {
  return row.subject !== undefined && TASTE_LOCAL_ONLY_SUBJECTS.includes(row.subject);
}

/**
 * Whether a preference stays on the machine, decided from its row alone: its subject is way of working, which never
 * leaves, or chat backs it and the user has not agreed to upload chat-derived taste.
 * @param row - The row to inspect.
 * @param isChatUploadAllowed - Whether `tasteChatUpload` lets chat-derived preferences leave the machine.
 * @returns True when the preference is not uploaded.
 */
export function isLocalOnlyTastePreference(
  row: Pick<ITastePreferenceRow, "subject" | "isChatBacked">,
  isChatUploadAllowed: boolean,
): boolean {
  return isLocalOnlyTasteSubject(row) || (row.isChatBacked === true && !isChatUploadAllowed);
}

/**
 * Screen one section for upload: leave out the preferences that stay on the machine and any with no evidence to send,
 * resolve each row's examples and newest evidence from its context fields, redact statements, scopes, evidence
 * excerpts, evidence sources and examples, mask profanity in all but the sources, and keep only the fields the backend
 * stores, the preference's and the section's creation and last-change times and the examples' written time among
 * them. A chat-derived preference that is uploaded goes through the same screen as every other. The prose context,
 * signal references, repeat corrections and every estimate source stay local. The input is not modified.
 * @param tasteSection - The section to screen, each row joined with its context entry.
 * @param isChatUploadAllowed - Whether `tasteChatUpload` lets chat-derived preferences leave the machine.
 * @returns The screened copy, how many spans were redacted or masked, and how many preferences stayed local.
 */
export function screenTasteSection(
  tasteSection: ITasteSection<ITasteJoinedPreference>,
  isChatUploadAllowed: boolean,
): ITasteSectionScreenResult {
  let sectionRedactionCount = 0;
  const redactText = (uploadedText: string): string => {
    const textRedaction = redactTasteText(uploadedText);
    sectionRedactionCount += textRedaction.redactionCount;
    return textRedaction.redactedText;
  };
  const screenWords = (uploadedWords: string): string => {
    const masking = maskProfanity(redactText(uploadedWords));
    sectionRedactionCount += masking.redactionCount;
    return masking.redactedText;
  };

  const uploadablePreferences = tasteSection.preferences.filter(
    (preference) => !isLocalOnlyTasteSubject(preference) && preference.evidence.length > 0,
  );
  const uploadedPreferences = uploadablePreferences.filter(
    (preference) => !isLocalOnlyTastePreference(preference, isChatUploadAllowed),
  );
  const screenedPreferences = uploadedPreferences.map(
    (preference): ITasteUploadedPreference => ({
      ...(preference.id === undefined ? {} : { id: preference.id }),
      ...(preference.subject === undefined ? {} : { subject: preference.subject }),
      statement: screenWords(preference.statement),
      appliesWhen: screenWords(preference.appliesWhen),
      evidence: preference.evidence.slice(0, TASTE_EVIDENCE_MAX_PER_PREFERENCE).map((evidence) => ({
        ...evidence,
        excerpt: screenWords(evidence.excerpt),
        // A source is a link or an id, which masking would break.
        ...(evidence.sourceRef === undefined ? {} : { sourceRef: redactText(evidence.sourceRef) }),
      })),
      ...(preference.examples === undefined
        ? {}
        : {
            examples: {
              follows: screenWords(preference.examples.follows),
              breaks: screenWords(preference.examples.breaks),
              ...(preference.examples.writtenAt === undefined ? {} : { writtenAt: preference.examples.writtenAt }),
            },
          }),
      category: preference.category,
      discipline: preference.discipline,
      signalCount: preference.signalCount,
      lastSeenAt: preference.lastSeenAt,
      ...(preference.firstSeenAt === undefined ? {} : { firstSeenAt: preference.firstSeenAt }),
      ...(preference.updatedAt === undefined ? {} : { updatedAt: preference.updatedAt }),
    }),
  );
  return {
    screenedSection: {
      preferences: screenedPreferences,
      distilledAt: tasteSection.distilledAt,
      ...(tasteSection.createdAt === undefined ? {} : { createdAt: tasteSection.createdAt }),
      ...(tasteSection.updatedAt === undefined ? {} : { updatedAt: tasteSection.updatedAt }),
    },
    redactionCount: sectionRedactionCount,
    keptLocalPreferenceCount: tasteSection.preferences.length - uploadedPreferences.length,
    keptLocalChatPreferenceCount: uploadablePreferences.length - uploadedPreferences.length,
  };
}

/**
 * Screen every section for upload: leave out way-of-working preferences, and chat-derived ones unless chat upload is
 * allowed, resolve each uploaded row's examples and evidence from its context fields, redact API keys, tokens, JWTs,
 * private keys, emails and password-like `key=value` pairs, and mask profanity, in every statement, scope, evidence
 * excerpt, evidence source and example (sources are not masked). The input is not modified.
 * @param tasteProfile - The profile to screen, each row joined with its context entry.
 * @param isChatUploadAllowed - Whether `tasteChatUpload` lets chat-derived preferences leave the machine.
 * @returns The screened copy, how many spans were redacted, and how many preferences stayed local.
 */
export function screenTasteProfile(
  tasteProfile: ITasteProfile<ITasteJoinedPreference>,
  isChatUploadAllowed: boolean,
): ITasteProfileScreenResult {
  let redactionCount = 0;
  let keptLocalPreferenceCount = 0;
  let keptLocalChatPreferenceCount = 0;

  let screenedUserSection: ITasteSection<ITasteUploadedPreference> | null = null;
  if (tasteProfile.userSection) {
    const userSectionScreen = screenTasteSection(tasteProfile.userSection, isChatUploadAllowed);
    screenedUserSection = userSectionScreen.screenedSection;
    redactionCount += userSectionScreen.redactionCount;
    keptLocalPreferenceCount += userSectionScreen.keptLocalPreferenceCount;
    keptLocalChatPreferenceCount += userSectionScreen.keptLocalChatPreferenceCount;
  }

  const screenedProjectSections: Record<string, ITasteSection<ITasteUploadedPreference>> = {};
  for (const [projectId, projectSection] of Object.entries(tasteProfile.projectSections)) {
    const projectSectionScreen = screenTasteSection(projectSection, isChatUploadAllowed);
    screenedProjectSections[projectId] = projectSectionScreen.screenedSection;
    redactionCount += projectSectionScreen.redactionCount;
    keptLocalPreferenceCount += projectSectionScreen.keptLocalPreferenceCount;
    keptLocalChatPreferenceCount += projectSectionScreen.keptLocalChatPreferenceCount;
  }

  return {
    screenedProfile: { userSection: screenedUserSection, projectSections: screenedProjectSections },
    redactionCount: redactionCount,
    keptLocalPreferenceCount: keptLocalPreferenceCount,
    keptLocalChatPreferenceCount: keptLocalChatPreferenceCount,
  };
}

/**
 * Screen custom discipline definitions for upload: redact and mask each name and covers line as a preference's text
 * is. The input is not modified.
 * @param customDisciplines - The user's definitions.
 * @returns The screened copies and how many spans were redacted or masked.
 */
export function screenTasteCustomDisciplines(
  customDisciplines: readonly ITasteCustomDiscipline[],
): ITasteCustomDisciplineScreenResult {
  let redactionCount = 0;
  const screenWords = (uploadedWords: string): string => {
    const textRedaction = redactTasteText(uploadedWords);
    const masking = maskProfanity(textRedaction.redactedText);
    redactionCount += textRedaction.redactionCount + masking.redactionCount;
    return masking.redactedText;
  };
  const screenedDisciplines = customDisciplines.map((customDiscipline) => ({
    ...customDiscipline,
    name: screenWords(customDiscipline.name),
    coversLine: screenWords(customDiscipline.coversLine),
  }));
  return { screenedDisciplines: screenedDisciplines, redactionCount: redactionCount };
}
