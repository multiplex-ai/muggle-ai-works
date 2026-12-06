/**
 * Local tools for agent-blind secret entry and the local safe. None of them takes or returns a secret value.
 */

import { getLogger } from "../../../shared/logger.js";
import {
  SecretEntryRequestInputSchema,
  SecretSafeListInputSchema,
  SecretSafeRemoveInputSchema,
} from "../../local/contracts/index.js";
import { requestSecretEntry } from "../../local/services/secret-entry/request-secret-entry.js";
import { SecretEntryStatus } from "../../local/services/secret-entry/secret-entry-types.js";
import { listSecretSafeEntries, removeSecretSafeEntry } from "../../local/services/secret-safe/secret-safe-store.js";
import type { ILocalMcpTool } from "../../local/types/index.js";
import {
  SECRET_ENTRY_REQUEST_TOOL_NAME,
  SECRET_SAFE_LIST_TOOL_NAME,
  SECRET_SAFE_REMOVE_TOOL_NAME,
} from "./tool-name-constants.js";

/** Opens the local entry form and blocks until the user saves, cancels, or it times out. */
export const secretEntryRequestTool: ILocalMcpTool = {
  name: SECRET_ENTRY_REQUEST_TOOL_NAME,
  description:
    "Collect secrets from the user without seeing them (an API key, token, password or any other value): opens a local form in the user's browser where they type each value, which is stored straight in the project's secrets (destination project) or the local safe on this machine (destination safe). Blocks until they save, cancel, or the timeout passes. Returns metadata only: status (created, cancelled, timed-out, failed) and per field its name, outcome and secretId (project) or ref safe:<name> (safe). Never ask for a secret value in chat; call this instead. On failed with reason browser-not-opened, show the user entryUrl.",
  inputSchema: SecretEntryRequestInputSchema,
  execute: async (ctx) => {
    const input = SecretEntryRequestInputSchema.parse(ctx.input);
    getLogger().info(`Executing ${SECRET_ENTRY_REQUEST_TOOL_NAME}`, {
      correlationId: ctx.correlationId,
      destination: input.destination,
      fieldCount: input.fields.length,
    });
    try {
      const entryOutcome = await requestSecretEntry({ ...input, correlationId: ctx.correlationId });
      return {
        content: JSON.stringify(entryOutcome, null, 2),
        isError: entryOutcome.status === SecretEntryStatus.Failed,
        data: entryOutcome,
      };
    } catch (error) {
      return {
        content: `Secret entry not started: ${error instanceof Error ? error.message : String(error)}`,
        isError: true,
      };
    }
  },
};

/** Lists the local safe's entries by name. */
export const secretSafeListTool: ILocalMcpTool = {
  name: SECRET_SAFE_LIST_TOOL_NAME,
  description:
    "List the entries in the local safe on this machine: each entry's name, ref (safe:<name>, passed as safeRefs to a local run), description, kind (value or file) and last update. Values are never returned.",
  inputSchema: SecretSafeListInputSchema,
  execute: async () => {
    const safeEntries = listSecretSafeEntries();
    return { content: JSON.stringify({ entries: safeEntries }, null, 2), isError: false, data: safeEntries };
  },
};

/** Removes one local safe entry. */
export const secretSafeRemoveTool: ILocalMcpTool = {
  name: SECRET_SAFE_REMOVE_TOOL_NAME,
  description:
    "Remove one entry from the local safe on this machine by name. A file entry's dotenv file is left untouched.",
  inputSchema: SecretSafeRemoveInputSchema,
  execute: async (ctx) => {
    const input = SecretSafeRemoveInputSchema.parse(ctx.input);
    const isRemoved = removeSecretSafeEntry(input.name);
    return {
      content: JSON.stringify({ name: input.name, removed: isRemoved }),
      isError: !isRemoved,
    };
  },
};
