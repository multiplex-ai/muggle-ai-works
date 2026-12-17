/**
 * Key-order-independent JSON, so two copies of a record compare equal whatever order their fields were written in.
 */

/**
 * Serialize a value with every object's keys sorted and undefined fields left out.
 * @param serializable - The value to serialize.
 * @returns The canonical JSON text.
 */
export function toCanonicalJson(serializable: unknown): string {
  if (Array.isArray(serializable)) {
    return `[${serializable.map((element) => toCanonicalJson(element)).join(",")}]`;
  }
  if (typeof serializable === "object" && serializable !== null) {
    const sortedEntries = Object.entries(serializable as Record<string, unknown>)
      .filter(([, fieldValue]) => fieldValue !== undefined)
      .sort(([leftKey], [rightKey]) => (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0));
    return `{${sortedEntries.map(([fieldKey, fieldValue]) => `${JSON.stringify(fieldKey)}:${toCanonicalJson(fieldValue)}`).join(",")}}`;
  }
  return JSON.stringify(serializable);
}
