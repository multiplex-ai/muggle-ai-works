import { randomUUID } from "node:crypto";

import { getLogger } from "../../../../shared/logger.js";
import { openBrowserUrl } from "../../../../shared/open-browser.js";
import { SECRET_SAFE_ENTRY_NAME_PATTERN } from "../secret-safe/secret-safe-constants.js";
import { SecretSafeUnavailableError } from "../secret-safe/secret-safe-errors.js";
import { createSecretSafeKeyStore, getOrCreateSecretSafeDataKey } from "../secret-safe/secret-safe-key-store.js";
import { listSecretSafeEntries } from "../secret-safe/secret-safe-store.js";
import { createProjectSecretGateway } from "./project-secret-gateway.js";
import { renderSecretEntryHtml } from "./render-secret-entry-html.js";
import {
  SECRET_ENTRY_DEFAULT_TIMEOUT_SECONDS,
  SECRET_ENTRY_MAX_TIMEOUT_SECONDS,
  SECRET_ENTRY_PRIVACY_CUE_BY_DESTINATION,
  SECRET_ENTRY_PROJECT_SECRET_NAME_PATTERN,
  SECRET_ENTRY_SAFE_TARGET_LABEL,
} from "./secret-entry-constants.js";
import { writeSecretEntryFieldsToSafe } from "./secret-entry-safe-write.js";
import { startSecretEntryServer } from "./secret-entry-server.js";
import {
  SecretEntryDestination,
  SecretEntryFailureReason,
  SecretEntryFieldFormat,
  SecretEntryFieldSource,
  SecretEntryStatus,
  type IPreparedSecretEntryDestination,
  type ISecretEntryDependencies,
  type ISecretEntryPageModel,
  type ISecretEntryRequest,
  type ISecretEntryResult,
} from "./secret-entry-types.js";
import { describeUpstreamFailure, uploadSecretEntryFields } from "./secret-entry-upload.js";

/**
 * Collect secret values from the user in a local form and store them in a project's secrets or the local safe.
 * Blocks until the user saves, cancels, or the timeout passes. The result carries metadata only, never a value.
 * Shared by the `muggle-local-secret-entry-request` tool and `muggle secret enter`.
 * @param request - Destination, project, purpose, fields and timeout.
 * @param dependencyOverrides - Collaborators to replace, for tests.
 * @returns Status and per-field outcomes; `failed` with `browser-not-opened` returns at once with the entry URL while the
 * form keeps waiting until the timeout.
 * @throws Error when the request itself is malformed.
 */
export async function requestSecretEntry(
  request: ISecretEntryRequest,
  dependencyOverrides: Partial<ISecretEntryDependencies> = {},
): Promise<ISecretEntryResult> {
  validateSecretEntryRequest(request);
  const dependencies: ISecretEntryDependencies = {
    openBrowserUrl: openBrowserUrl,
    createProjectSecretGateway: createProjectSecretGateway,
    createKeyStore: () => createSecretSafeKeyStore(),
    ...dependencyOverrides,
  };
  const logger = getLogger();
  const correlationId = request.correlationId ?? randomUUID();
  const timeoutSeconds = Math.min(
    request.timeoutSeconds ?? SECRET_ENTRY_DEFAULT_TIMEOUT_SECONDS,
    SECRET_ENTRY_MAX_TIMEOUT_SECONDS,
  );
  const resultBase = {
    destination: request.destination,
    ...(request.destination === SecretEntryDestination.Project ? { projectId: request.projectId } : {}),
  };

  const preparedOrFailure = await prepareDestination(request, dependencies, correlationId);
  if ("status" in preparedOrFailure) {
    return { ...resultBase, ...preparedOrFailure };
  }

  const pageModel = buildSecretEntryPageModel({
    request: request,
    targetLabel: preparedOrFailure.targetLabel,
    existingNames: preparedOrFailure.existingNames,
    timeoutSeconds: timeoutSeconds,
  });
  const entryServer = await startSecretEntryServer({
    fieldNames: request.fields.map((field) => field.name),
    renderPage: (cspNonce) => renderSecretEntryHtml(pageModel, cspNonce),
    storeFields: preparedOrFailure.storeFields,
    timeoutMs: timeoutSeconds * 1000,
  });
  const logSettledOutcome = (status: SecretEntryStatus) =>
    logger.info("Secret entry settled", {
      correlationId: correlationId,
      destination: request.destination,
      status: status,
      fieldCount: request.fields.length,
    });

  const browserOpening = await dependencies.openBrowserUrl({
    url: entryServer.entryUrl,
    displayUrl: entryServer.displayUrl,
  });
  if (!browserOpening.opened) {
    logger.warn("Secret entry page could not be opened; returning its URL", {
      correlationId: correlationId,
      displayUrl: entryServer.displayUrl,
    });
    void entryServer.outcome.then((serverOutcome) => logSettledOutcome(serverOutcome.status));
    return {
      ...resultBase,
      status: SecretEntryStatus.Failed,
      reason: SecretEntryFailureReason.BrowserNotOpened,
      entryUrl: entryServer.entryUrl,
      error: "The browser could not be opened. Show the user entryUrl to open by hand; it stays open until the timeout.",
      fields: [],
    };
  }

  const serverOutcome = await entryServer.outcome;
  logSettledOutcome(serverOutcome.status);
  return { ...resultBase, status: serverOutcome.status, fields: serverOutcome.fields };
}

/**
 * What the page shows for a tool or CLI entry: its fields as generic secrets unless they name a format, a replace warning
 * on each name that already exists, and the privacy cue of its destination.
 * @param params.request - The entry request.
 * @param params.targetLabel - Project name, or the safe's label.
 * @param params.existingNames - Names already at the destination.
 * @param params.timeoutSeconds - How long the form stays open.
 * @returns The page model.
 */
export function buildSecretEntryPageModel(params: {
  request: ISecretEntryRequest;
  targetLabel: string;
  existingNames: ReadonlySet<string>;
  timeoutSeconds: number;
}): ISecretEntryPageModel {
  return {
    destination: params.request.destination,
    targetLabel: params.targetLabel,
    purpose: params.request.purpose,
    timeoutSeconds: params.timeoutSeconds,
    privacyCue: SECRET_ENTRY_PRIVACY_CUE_BY_DESTINATION[params.request.destination],
    fields: params.request.fields.map((field) => ({
      ...field,
      format: field.format ?? SecretEntryFieldFormat.GenericSecret,
      isReplacingExisting: params.existingNames.has(field.name),
    })),
  };
}

async function prepareDestination(
  request: ISecretEntryRequest,
  dependencies: ISecretEntryDependencies,
  correlationId: string,
): Promise<IPreparedSecretEntryDestination | Pick<ISecretEntryResult, "status" | "reason" | "error" | "fields">> {
  if (request.destination === SecretEntryDestination.Project) {
    const projectId = request.projectId as string;
    const gateway = dependencies.createProjectSecretGateway(correlationId);
    let targetLabel: string;
    let existingSecretIdsByName: Map<string, string>;
    try {
      targetLabel = await gateway.readProjectName(projectId);
      existingSecretIdsByName = await gateway.listSecretIdsByName(projectId);
    } catch (error) {
      return {
        status: SecretEntryStatus.Failed,
        reason: SecretEntryFailureReason.ProjectUnavailable,
        error: `Could not read the project's secrets: ${describeUpstreamFailure(error)}`,
        fields: [],
      };
    }
    return {
      targetLabel: targetLabel,
      existingNames: new Set(existingSecretIdsByName.keys()),
      storeFields: (submittedFields) =>
        uploadSecretEntryFields({
          gateway: gateway,
          projectId: projectId,
          fields: request.fields,
          submittedFields: submittedFields,
          existingSecretIdsByName: existingSecretIdsByName,
        }),
    };
  }

  let dataKey: Buffer | undefined;
  let existingNames: Set<string>;
  try {
    existingNames = new Set(listSecretSafeEntries().map((entry) => entry.name));
    if (request.fields.some((field) => field.source === SecretEntryFieldSource.Typed)) {
      dataKey = await getOrCreateSecretSafeDataKey(dependencies.createKeyStore());
    }
  } catch (error) {
    return {
      status: SecretEntryStatus.Failed,
      reason: SecretEntryFailureReason.SafeUnavailable,
      error:
        error instanceof SecretSafeUnavailableError
          ? error.message
          : `The local safe could not be read: ${error instanceof Error ? error.message : String(error)}`,
      fields: [],
    };
  }
  return {
    targetLabel: SECRET_ENTRY_SAFE_TARGET_LABEL,
    existingNames: existingNames,
    storeFields: async (submittedFields) =>
      writeSecretEntryFieldsToSafe({ fields: request.fields, submittedFields: submittedFields, dataKey: dataKey }),
  };
}

/**
 * Reject a request the form cannot serve. Messages name fields, never values.
 * @throws Error for a missing project, no fields, a bad or repeated name, or a file field outside the safe.
 */
function validateSecretEntryRequest(request: ISecretEntryRequest): void {
  if (request.destination === SecretEntryDestination.Project && !request.projectId) {
    throw new Error("projectId is required when the destination is project.");
  }
  if (request.fields.length === 0) {
    throw new Error("Name at least one field to collect.");
  }
  const namePattern =
    request.destination === SecretEntryDestination.Safe
      ? SECRET_SAFE_ENTRY_NAME_PATTERN
      : SECRET_ENTRY_PROJECT_SECRET_NAME_PATTERN;
  const seenNames = new Set<string>();
  for (const field of request.fields) {
    if (!namePattern.test(field.name)) {
      throw new Error(`Field name "${field.name}" is not allowed; use letters, digits and underscores.`);
    }
    if (seenNames.has(field.name)) {
      throw new Error(`Field ${field.name} is named twice.`);
    }
    seenNames.add(field.name);
    if (field.source === SecretEntryFieldSource.File && request.destination !== SecretEntryDestination.Safe) {
      throw new Error(`Field ${field.name} reads a file, which only the safe destination supports.`);
    }
  }
}
