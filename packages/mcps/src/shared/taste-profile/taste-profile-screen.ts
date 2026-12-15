/**
 * Screens a taste profile before it leaves the machine: drops the preferences that stay local, redacts secrets,
 * emails and credentials, masks profanity, and sends only the fields the backend stores.
 */

import {
  TASTE_LOCAL_ONLY_EVIDENCE_KINDS,
  TASTE_LOCAL_ONLY_SUBJECTS,
  TASTE_PROFANITY_MASK_CHARACTER,
  TASTE_PROFANITY_PATTERN,
  TASTE_REDACTION_MARKER,
  TASTE_REDACTION_PATTERNS,
} from "./constants.js";
import type {
  ITastePreference,
  ITasteProfile,
  ITasteProfileScreenResult,
  ITasteSection,
  ITasteSectionScreenResult,
  ITasteTextRedaction,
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

/**
 * Whether a preference stays on the machine: its subject is way of working, or it rests on chat, whose upload the
 * user has not agreed to.
 * @param preference - The preference to inspect.
 * @returns True when the preference is never uploaded.
 */
export function isLocalOnlyTastePreference(preference: ITastePreference): boolean {
  return (
    (preference.subject !== undefined && TASTE_LOCAL_ONLY_SUBJECTS.includes(preference.subject)) ||
    preference.evidence.some((evidence) => TASTE_LOCAL_ONLY_EVIDENCE_KINDS.includes(evidence.kind))
  );
}

/**
 * Screen one section for upload: leave out the preferences that stay on the machine, redact statements, contexts,
 * evidence excerpts, evidence sources and examples, mask profanity in all but the sources, and keep only the fields
 * the backend stores (first-seen time and repeat corrections stay local). The input is not modified.
 * @param tasteSection - The section to screen.
 * @returns The screened copy, how many spans were redacted or masked, and how many preferences stayed local.
 */
export function screenTasteSection(tasteSection: ITasteSection): ITasteSectionScreenResult {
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

  const uploadedPreferences = tasteSection.preferences.filter((preference) => !isLocalOnlyTastePreference(preference));
  const screenedPreferences = uploadedPreferences.map(
    (preference): ITastePreference => ({
      ...(preference.id === undefined ? {} : { id: preference.id }),
      ...(preference.subject === undefined ? {} : { subject: preference.subject }),
      statement: screenWords(preference.statement),
      appliesWhen: screenWords(preference.appliesWhen),
      evidence: preference.evidence.map((evidence) => ({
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
            },
          }),
      category: preference.category,
      discipline: preference.discipline,
      signalCount: preference.signalCount,
      lastSeenAt: preference.lastSeenAt,
    }),
  );
  return {
    screenedSection: { ...tasteSection, preferences: screenedPreferences },
    redactionCount: sectionRedactionCount,
    keptLocalPreferenceCount: tasteSection.preferences.length - uploadedPreferences.length,
  };
}

/**
 * Screen every section for upload: leave out way-of-working and chat-derived preferences, redact API keys, tokens,
 * JWTs, private keys, emails and password-like `key=value` pairs, and mask profanity, in every statement, context,
 * evidence excerpt, evidence source and example (sources are not masked). The input is not modified.
 * @param tasteProfile - The profile to screen.
 * @returns The screened copy, how many spans were redacted, and how many preferences stayed local.
 */
export function screenTasteProfile(tasteProfile: ITasteProfile): ITasteProfileScreenResult {
  let redactionCount = 0;
  let keptLocalPreferenceCount = 0;

  let screenedUserSection: ITasteSection | null = null;
  if (tasteProfile.userSection) {
    const userSectionScreen = screenTasteSection(tasteProfile.userSection);
    screenedUserSection = userSectionScreen.screenedSection;
    redactionCount += userSectionScreen.redactionCount;
    keptLocalPreferenceCount += userSectionScreen.keptLocalPreferenceCount;
  }

  const screenedProjectSections: Record<string, ITasteSection> = {};
  for (const [projectId, projectSection] of Object.entries(tasteProfile.projectSections)) {
    const projectSectionScreen = screenTasteSection(projectSection);
    screenedProjectSections[projectId] = projectSectionScreen.screenedSection;
    redactionCount += projectSectionScreen.redactionCount;
    keptLocalPreferenceCount += projectSectionScreen.keptLocalPreferenceCount;
  }

  return {
    screenedProfile: { userSection: screenedUserSection, projectSections: screenedProjectSections },
    redactionCount: redactionCount,
    keptLocalPreferenceCount: keptLocalPreferenceCount,
  };
}
