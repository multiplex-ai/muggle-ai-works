/**
 * Screens a taste profile for secrets, emails and credentials, and masks profanity, before it leaves the machine.
 */

import {
  TASTE_PROFANITY_MASK_CHARACTER,
  TASTE_PROFANITY_PATTERN,
  TASTE_REDACTION_MARKER,
  TASTE_REDACTION_PATTERNS,
} from "./constants.js";
import type {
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
 * Redact one section's statements, contexts, evidence excerpts, evidence sources and examples, and mask profanity
 * in all but the sources. The input is not modified.
 * @param tasteSection - The section to screen.
 * @returns The screened copy and how many spans were redacted or masked.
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

  const screenedPreferences = tasteSection.preferences.map((preference) => ({
    ...preference,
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
  }));
  return {
    screenedSection: { ...tasteSection, preferences: screenedPreferences },
    redactionCount: sectionRedactionCount,
  };
}

/**
 * Redact API keys, tokens, JWTs, private keys, emails and password-like `key=value` pairs, and mask profanity, in
 * every statement, context, evidence excerpt, evidence source and example (sources are not masked). The input is not modified.
 * @param tasteProfile - The profile to screen.
 * @returns The screened copy and how many spans were redacted.
 */
export function screenTasteProfile(tasteProfile: ITasteProfile): ITasteProfileScreenResult {
  let redactionCount = 0;

  let screenedUserSection: ITasteSection | null = null;
  if (tasteProfile.userSection) {
    const userSectionScreen = screenTasteSection(tasteProfile.userSection);
    screenedUserSection = userSectionScreen.screenedSection;
    redactionCount += userSectionScreen.redactionCount;
  }

  const screenedProjectSections: Record<string, ITasteSection> = {};
  for (const [projectId, projectSection] of Object.entries(tasteProfile.projectSections)) {
    const projectSectionScreen = screenTasteSection(projectSection);
    screenedProjectSections[projectId] = projectSectionScreen.screenedSection;
    redactionCount += projectSectionScreen.redactionCount;
  }

  return {
    screenedProfile: { userSection: screenedUserSection, projectSections: screenedProjectSections },
    redactionCount: redactionCount,
  };
}
