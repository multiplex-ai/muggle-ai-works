/**
 * Masking for Gmail values shown to the user, so a connected inbox is recognizable
 * without printing it in full.
 */

import { GMAIL_MASK_PREFIX, GMAIL_MASK_VISIBLE_CHARS } from "./gmail-constants.js";

/**
 * Mask an email's local part, keeping its domain.
 * @param emailAddress - The address to mask.
 * @returns E.g. `al…@gmail.com`.
 */
export function maskGmailEmailAddress(emailAddress: string): string {
  const atIndex = emailAddress.lastIndexOf("@");
  if (atIndex <= 0) {
    return `${GMAIL_MASK_PREFIX}${emailAddress.slice(-GMAIL_MASK_VISIBLE_CHARS)}`;
  }
  const localPart = emailAddress.slice(0, atIndex);
  const domain = emailAddress.slice(atIndex);
  if (localPart.length <= GMAIL_MASK_VISIBLE_CHARS) {
    return `${GMAIL_MASK_PREFIX}${domain}`;
  }
  return `${localPart.slice(0, GMAIL_MASK_VISIBLE_CHARS)}${GMAIL_MASK_PREFIX}${domain}`;
}
