/**
 * `muggle secret` CLI handlers: the agent-blind entry form and the local safe. They call the same functions as the
 * `muggle-local-secret-*` tools and print JSON that never carries a value.
 */

import {
  listSecretSafeEntries,
  removeSecretSafeEntry,
  requestSecretEntry,
  SecretEntryDestination,
  SecretEntryFieldSource,
  SecretEntryStatus,
  type ISecretEntryField,
} from "@muggleai/mcp";
import { SECRET_FIELD_SPEC_FILE_FLAG, SECRET_FIELD_SPEC_MASKED_FLAG } from "./secret-command-constants.js";
import type { ISecretEnterCommandOptions } from "./secret-command-types.js";

/**
 * Parse one `--field` spec.
 * @param fieldSpec - `<name>=<description>[:masked][:file]`, e.g. `devto_password=dev.to login password:masked`.
 * @returns The field.
 * @throws Error when the spec has no `=` or no description.
 */
export function parseSecretEntryFieldSpec(fieldSpec: string): ISecretEntryField {
  const separatorPosition = fieldSpec.indexOf("=");
  if (separatorPosition <= 0) {
    throw new Error(`--field "${fieldSpec}" must look like <name>=<description>[:masked][:file].`);
  }
  const descriptionParts = fieldSpec.slice(separatorPosition + 1).split(":");
  let isMasked = false;
  let source = SecretEntryFieldSource.Typed;
  // Flags are read off the end, so a description may itself contain a colon.
  while (descriptionParts.length > 1) {
    const trailingPart = descriptionParts[descriptionParts.length - 1].trim();
    if (trailingPart === SECRET_FIELD_SPEC_MASKED_FLAG) {
      isMasked = true;
    } else if (trailingPart === SECRET_FIELD_SPEC_FILE_FLAG) {
      source = SecretEntryFieldSource.File;
    } else {
      break;
    }
    descriptionParts.pop();
  }
  const description = descriptionParts.join(":").trim();
  if (description === "") {
    throw new Error(`--field "${fieldSpec}" needs a description after "=".`);
  }
  return {
    name: fieldSpec.slice(0, separatorPosition).trim(),
    description: description,
    isMasked: isMasked,
    source: source,
  };
}

/**
 * `muggle secret enter`: open the entry form, wait for the outcome, print it as JSON.
 * @param options - Parsed command options.
 */
export async function secretEnterCommand(options: ISecretEnterCommandOptions): Promise<void> {
  const destination = (options.destination ?? SecretEntryDestination.Project) as SecretEntryDestination;
  if (!Object.values(SecretEntryDestination).includes(destination)) {
    console.error(`--destination must be ${Object.values(SecretEntryDestination).join(" or ")}.`);
    process.exitCode = 1;
    return;
  }
  try {
    const entryOutcome = await requestSecretEntry({
      destination: destination,
      projectId: options.project,
      purpose: options.purpose,
      fields: options.field.map(parseSecretEntryFieldSpec),
      timeoutSeconds: options.timeout ? Number.parseInt(options.timeout, 10) : undefined,
    });
    console.log(JSON.stringify(entryOutcome, null, 2));
    if (entryOutcome.status === SecretEntryStatus.Failed) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

/** `muggle secret safe list`: print the local safe's entries as JSON, without values. */
export function secretSafeListCommand(): void {
  console.log(JSON.stringify({ entries: listSecretSafeEntries() }, null, 2));
}

/**
 * `muggle secret safe remove <name>`: delete one local safe entry.
 * @param entryName - The entry's name, without the `safe:` prefix.
 */
export function secretSafeRemoveCommand(entryName: string): void {
  const isRemoved = removeSecretSafeEntry(entryName);
  console.log(JSON.stringify({ name: entryName, removed: isRemoved }));
  if (!isRemoved) {
    process.exitCode = 1;
  }
}
