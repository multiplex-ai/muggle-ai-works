import type { IUpstreamCall } from "../../e2e/types.js";
import type { ISecretCreateCallInput, ISecretUpdateCallInput } from "./secret-upstream-types.js";
import { MUGGLE_TEST_PREFIX } from "./upstream-route-constants.js";

/**
 * The call listing a project's secrets.
 * @param projectId - Project whose secrets to list.
 * @returns The upstream GET.
 */
export function buildSecretListCall(projectId: string): IUpstreamCall {
  return {
    method: "GET",
    path: `${MUGGLE_TEST_PREFIX}/secrets`,
    queryParams: { projectId: projectId },
  };
}

/**
 * The call creating one secret.
 * @param secretCreateInput - Project, name, value, description and source.
 * @returns The upstream POST.
 */
export function buildSecretCreateCall(secretCreateInput: ISecretCreateCallInput): IUpstreamCall {
  return {
    method: "POST",
    path: `${MUGGLE_TEST_PREFIX}/secrets`,
    body: {
      projectId: secretCreateInput.projectId,
      secretName: secretCreateInput.name,
      value: secretCreateInput.value,
      description: secretCreateInput.description,
      source: secretCreateInput.source,
    },
  };
}

/**
 * The call updating one secret; only the fields given are sent.
 * @param secretUpdateInput - Secret id and the fields to change.
 * @returns The upstream PUT.
 */
export function buildSecretUpdateCall(secretUpdateInput: ISecretUpdateCallInput): IUpstreamCall {
  const body: Record<string, unknown> = {};
  if (secretUpdateInput.name !== undefined) body.name = secretUpdateInput.name;
  if (secretUpdateInput.value !== undefined) body.value = secretUpdateInput.value;
  if (secretUpdateInput.description !== undefined) body.description = secretUpdateInput.description;
  return {
    method: "PUT",
    path: `${MUGGLE_TEST_PREFIX}/secrets/${secretUpdateInput.secretId}`,
    body: body,
  };
}
