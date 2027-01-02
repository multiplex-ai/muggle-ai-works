import { MASK_PREFIX, MASK_SUFFIX, SECRET_PATTERNS } from "./constants.js";

/**
 * Replaces every secret in a text with `[masked:<kind>]`, keeping the label that introduced it (`Bearer `, `password=`).
 * @returns The masked text; the original never leaves this function.
 */
export function maskSecretsInText(text: string): string {
  let maskedText = text;
  for (const secretPattern of SECRET_PATTERNS) {
    const mask = `${MASK_PREFIX}${secretPattern.kind}${MASK_SUFFIX}`;
    maskedText = maskedText.replace(secretPattern.pattern, (...matchParts: string[]) => {
      const keptPrefix = matchParts.slice(1, 1 + secretPattern.keptGroupCount).join("");
      return `${keptPrefix}${mask}`;
    });
  }
  return maskedText;
}

function maskStringsIn(value: unknown): unknown {
  if (typeof value === "string") return maskSecretsInText(value);
  if (Array.isArray(value)) return value.map(maskStringsIn);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, maskStringsIn(nested)]));
  }
  return value;
}

/**
 * Masks every string value of one JSONL line, so a mask never breaks the line's JSON; a line that is not JSON is masked
 * as text.
 */
export function maskSecretsInJsonLine(line: string): string {
  try {
    return JSON.stringify(maskStringsIn(JSON.parse(line)));
  } catch {
    return maskSecretsInText(line);
  }
}
