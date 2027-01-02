import { COMMENT_KEY_PREFIX } from "./constants.js";
import { FieldShapeKind, type FieldShape } from "./types.js";

/**
 * The path of every field `shape` does not know. The harness ignores such a
 * field without a word, so a scenario that relies on one tests nothing.
 *
 * Output shape: `["scenarios[3].expect.printedMatches"]`
 */
export function listUnknownFields(authored: unknown, shape: FieldShape, fieldPath = ""): string[] {
  if (shape === FieldShapeKind.Anything || authored === null || typeof authored !== "object") return [];
  if (Array.isArray(authored)) {
    return authored.flatMap((entry, index) => listUnknownFields(entry, shape, `${fieldPath}[${index}]`));
  }
  return Object.entries(authored).flatMap(([key, child]) => {
    if (key.startsWith(COMMENT_KEY_PREFIX)) return [];
    const childPath = fieldPath ? `${fieldPath}.${key}` : key;
    if (shape.kind === FieldShapeKind.Map) return listUnknownFields(child, shape.entry, childPath);
    if (!Object.hasOwn(shape.fields, key)) return [childPath];
    return listUnknownFields(child, shape.fields[key], childPath);
  });
}
