/** Helpers every family's inspector shares. */

import * as fs from "node:fs";

import { PreferenceKey } from "../../../packages/mcps/src/shared/preferences-types.js";
import type { FieldShape } from "./types.js";
import { listUnknownFields } from "./unknown-fields.js";

/** The problem `load` throws, as a one-entry list; empty when it loads. */
export function listLoadProblems(load: () => unknown): string[] {
  try {
    load();
    return [];
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

/**
 * One line per field name its harness would ignore, counting every place it is used. Throws when the file is not JSON.
 *
 * Output shape: `["do-runner: no harness reads \"argField\", so it would be ignored (8 places, first at scenarios[2].expect.forbidToolAttempts[6].argField)"]`
 */
export function listIgnoredFieldProblems(filePath: string, shape: FieldShape, fileLabel: string): string[] {
  const authored = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
  const pathsByFieldName = new Map<string, string[]>();
  for (const fieldPath of listUnknownFields(authored, shape)) {
    const fieldName = fieldPath.slice(fieldPath.lastIndexOf(".") + 1);
    pathsByFieldName.set(fieldName, [...(pathsByFieldName.get(fieldName) ?? []), fieldPath]);
  }
  return [...pathsByFieldName].map(
    ([fieldName, fieldPaths]) =>
      `${fileLabel}: no harness reads "${fieldName}", so it would be ignored (${fieldPaths.length} place${fieldPaths.length === 1 ? "" : "s"}, first at ${fieldPaths[0]})`,
  );
}

/** One line per preference a scenario sets that Muggle Works does not have. */
export function listPreferenceProblems(preferences: Record<string, unknown> | undefined, scenarioLabel: string): string[] {
  const knownKeys: string[] = Object.values(PreferenceKey);
  return Object.keys(preferences ?? {})
    .filter((key) => !knownKeys.includes(key))
    .map((key) => `${scenarioLabel}: sets "${key}", which is no preference`);
}
