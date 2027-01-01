/** The only code that holds a run's secret values: it puts them in Studio's environment and takes them out of its output. */

import type { IIosLocalRunAppResult } from "../../types/ios-local-run-types.js";
import { applySafeRefsToEnv, toSafeRefEnvName } from "../secret-safe/resolve-secret-ref.js";
import { REDACTED_SECRET } from "./ios-local-run-constants.js";
import type { IIosRunSecrets } from "./ios-local-run-types.js";

export async function resolveIosRunSecrets(safeRefs: Record<string, string> = {}): Promise<IIosRunSecrets> {
  const { env } = await applySafeRefsToEnv({}, safeRefs);
  return {
    references: Object.keys(safeRefs).map((name) => ({ name: name, environmentVariableName: toSafeRefEnvName(name) })),
    environment: env as Record<string, string>,
  };
}

const escapeForJson = (text: string): string => JSON.stringify(text).slice(1, -1);

function encodeForUrl(text: string): string {
  try {
    return encodeURIComponent(text);
  } catch {
    // Half a surrogate pair has no URL form.
    return text;
  }
}

export function redactSecretValues(text: string, secrets: IIosRunSecrets): string {
  const forms = Object.values(secrets.environment)
    // The forms Studio masks: plain, in JSON, in JSON inside JSON, and in a URL.
    .flatMap((value) => [value, escapeForJson(value), escapeForJson(escapeForJson(value)), encodeForUrl(value)])
    .filter((form) => form !== "")
    // Longest first, so a value inside another does not leave the rest of it behind.
    .sort((first, second) => second.length - first.length);
  return forms.reduce((redacted, form) => redacted.replaceAll(form, REDACTED_SECRET), text);
}

export function redactIosRunResult(result: IIosLocalRunAppResult, secrets: IIosRunSecrets): IIosLocalRunAppResult {
  const redact = (text: string): string => redactSecretValues(text, secrets);
  return {
    ...result,
    headline: redact(result.headline),
    summary: redact(result.summary),
    evidence: redact(result.evidence),
    steps: result.steps.map((step) => ({ ...step, description: redact(step.description) })),
  };
}
