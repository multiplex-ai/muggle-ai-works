/**
 * Screens a taste profile for secrets, emails and credentials before it leaves the machine.
 */

import { TASTE_REDACTION_MARKER, TASTE_REDACTION_PATTERNS } from "./constants.js";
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

/**
 * Redact one section's statements, contexts, evidence excerpts and evidence sources. The input is not modified.
 * @param tasteSection - The section to screen.
 * @returns The screened copy and how many spans were redacted.
 */
export function screenTasteSection(tasteSection: ITasteSection): ITasteSectionScreenResult {
  let sectionRedactionCount = 0;
  const redactText = (uploadedText: string): string => {
    const textRedaction = redactTasteText(uploadedText);
    sectionRedactionCount += textRedaction.redactionCount;
    return textRedaction.redactedText;
  };

  const screenedPreferences = tasteSection.preferences.map((preference) => ({
    ...preference,
    statement: redactText(preference.statement),
    appliesWhen: redactText(preference.appliesWhen),
    evidence: preference.evidence.map((evidence) => ({
      ...evidence,
      excerpt: redactText(evidence.excerpt),
      ...(evidence.sourceRef === undefined ? {} : { sourceRef: redactText(evidence.sourceRef) }),
    })),
  }));
  return {
    screenedSection: { ...tasteSection, preferences: screenedPreferences },
    redactionCount: sectionRedactionCount,
  };
}

/**
 * Redact API keys, tokens, JWTs, private keys, emails and password-like `key=value` pairs from
 * every statement, context, evidence excerpt and evidence source. The input is not modified.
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
