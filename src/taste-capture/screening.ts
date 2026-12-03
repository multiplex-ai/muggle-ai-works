/**
 * Screens chat text before anything else sees it.
 */

import { TASTE_CAPTURE_PHONE_PATTERNS } from "../../packages/mcps/src/shared/taste-profile/constants.js";
import { redactTasteText } from "../../packages/mcps/src/shared/taste-profile/taste-profile-screen.js";

/** The text with secrets, emails, credentials and phone numbers redacted. Screen before cutting, so no secret is halved. */
export function screenChatText(chatText: string): string {
  return redactTasteText(chatText, TASTE_CAPTURE_PHONE_PATTERNS).redactedText;
}
