import { GatewayError } from "../../../e2e/types.js";
import { SECRET_ENTRY_EMPTY_VALUE_ERROR } from "./secret-entry-constants.js";
import {
  SecretEntryFieldOutcome,
  type IProjectSecretGateway,
  type ISecretEntryField,
  type ISecretEntryFieldResult,
  type ISecretEntrySubmittedField,
} from "./secret-entry-types.js";

/**
 * Store each submitted field as a project secret: update the existing secret of the same name, or create one.
 * A field that fails carries an error built from the upstream status only.
 * @param uploadParams.gateway - The project's secret store.
 * @param uploadParams.projectId - Project to write to.
 * @param uploadParams.fields - The requested fields, for their descriptions.
 * @param uploadParams.submittedFields - Values the page submitted.
 * @param uploadParams.existingSecretIdsByName - Secret ids by name; updated in place as secrets are created.
 * @returns One outcome per submitted field, in submit order.
 */
export async function uploadSecretEntryFields(uploadParams: {
  gateway: IProjectSecretGateway;
  projectId: string;
  fields: ISecretEntryField[];
  submittedFields: ISecretEntrySubmittedField[];
  existingSecretIdsByName: Map<string, string>;
}): Promise<ISecretEntryFieldResult[]> {
  const fieldResults: ISecretEntryFieldResult[] = [];
  for (const submittedField of uploadParams.submittedFields) {
    const requestedField = uploadParams.fields.find((field) => field.name === submittedField.name);
    if (!submittedField.value) {
      fieldResults.push({
        name: submittedField.name,
        outcome: SecretEntryFieldOutcome.Failed,
        error: SECRET_ENTRY_EMPTY_VALUE_ERROR,
      });
      continue;
    }
    const secretWrite = {
      projectId: uploadParams.projectId,
      name: submittedField.name,
      value: submittedField.value,
      description: requestedField?.description ?? submittedField.name,
    };
    const existingSecretId = uploadParams.existingSecretIdsByName.get(submittedField.name);
    try {
      if (existingSecretId) {
        const secretId = await uploadParams.gateway.updateSecret(existingSecretId, secretWrite);
        fieldResults.push({ name: submittedField.name, outcome: SecretEntryFieldOutcome.Updated, secretId: secretId });
      } else {
        const secretId = await uploadParams.gateway.createSecret(secretWrite);
        uploadParams.existingSecretIdsByName.set(submittedField.name, secretId);
        fieldResults.push({ name: submittedField.name, outcome: SecretEntryFieldOutcome.Created, secretId: secretId });
      }
    } catch (error) {
      fieldResults.push({
        name: submittedField.name,
        outcome: SecretEntryFieldOutcome.Failed,
        error: `Upload failed: ${describeUpstreamFailure(error)}`,
      });
    }
  }
  return fieldResults;
}

/**
 * A failure message from the upstream status and error code alone, so nothing from the request reaches the agent.
 * @param error - What the upstream call threw.
 * @returns The message, e.g. `Muggle AI answered 403 (FORBIDDEN).`
 */
export function describeUpstreamFailure(error: unknown): string {
  if (error instanceof GatewayError) {
    return `Muggle AI answered ${error.statusCode ?? "without a status"} (${error.code}).`;
  }
  return "Muggle AI could not be reached.";
}
