/**
 * Escape text for an HTML text node or a double-quoted attribute.
 * @param text - Untrusted text.
 * @returns The text with `&`, `<`, `>` and `"` escaped.
 */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
