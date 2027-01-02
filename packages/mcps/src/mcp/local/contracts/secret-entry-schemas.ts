/**
 * Zod schemas for the agent-blind secret entry and local safe MCP tools.
 */

import { z } from "zod";

import { SECRET_ENTRY_MAX_TIMEOUT_SECONDS } from "../services/secret-entry/secret-entry-constants.js";
import { SecretEntryDestination, SecretEntryFieldSource } from "../services/secret-entry/secret-entry-types.js";
import { SECRET_SAFE_ENTRY_NAME_PATTERN } from "../services/secret-safe/secret-safe-constants.js";

/** One field the entry form collects. */
export const SecretEntryFieldInputSchema = z.object({
  name: z.string().min(1).describe("Secret name, e.g. openai_api_key or devto_password; an existing secret of this name is replaced after a warning"),
  description: z.string().min(1).describe("What the value is, shown under the input"),
  isMasked: z.boolean().default(true).describe("Hide the typed value (default true)"),
  source: z
    .enum(SecretEntryFieldSource)
    .default(SecretEntryFieldSource.Typed)
    .describe("typed: the user types the value. file (safe only): the user names a dotenv file and key"),
  fileHint: z.string().optional().describe("file source: suggested dotenv path, which the user can change"),
});

/** Input for muggle-local-secret-entry-request. */
export const SecretEntryRequestInputSchema = z
  .object({
    destination: z
      .enum(SecretEntryDestination)
      .default(SecretEntryDestination.Project)
      .describe("project (default): the project's secrets. safe: the local safe on this machine"),
    projectId: z.string().min(1).optional().describe("Project ID (UUID); required for the project destination"),
    purpose: z.string().min(1).describe("Why the secrets are needed, shown at the top of the form"),
    fields: z.array(SecretEntryFieldInputSchema).min(1).describe("Fields to collect, in display order"),
    timeoutSeconds: z
      .number()
      .int()
      .positive()
      .max(SECRET_ENTRY_MAX_TIMEOUT_SECONDS)
      .optional()
      .describe(`Seconds to wait for the user (default 300, max ${SECRET_ENTRY_MAX_TIMEOUT_SECONDS})`),
  })
  .refine((entryRequest) => entryRequest.destination !== SecretEntryDestination.Project || !!entryRequest.projectId, {
    message: "projectId is required when destination is project",
  });

export type SecretEntryRequestInput = z.infer<typeof SecretEntryRequestInputSchema>;

/** Input for muggle-local-secret-safe-list. */
export const SecretSafeListInputSchema = z.object({});

/** Input for muggle-local-secret-safe-remove. */
export const SecretSafeRemoveInputSchema = z.object({
  name: z.string().regex(SECRET_SAFE_ENTRY_NAME_PATTERN).describe("Safe entry name, without the safe: prefix"),
});

export type SecretSafeRemoveInput = z.infer<typeof SecretSafeRemoveInputSchema>;

/**
 * Field name to `safe:<name>`, resolved into `MUGGLE_SAFE_<FIELD>` runner environment variables at launch. Kept
 * pattern-free because the generation tool's schema sits at Codex's 5,000-byte limit; refs are validated on resolution.
 */
export const SafeRefsInputSchema = z
  .record(z.string(), z.string())
  .optional()
  .describe("{field: \"safe:<name>\"}, each set as env var MUGGLE_SAFE_<FIELD>; an account or card entry is sealed for the run instead");
