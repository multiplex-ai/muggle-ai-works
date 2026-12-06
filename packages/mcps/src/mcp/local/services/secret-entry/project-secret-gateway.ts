import { getCallerCredentialsAsync } from "../../../../shared/auth.js";
import type { IUpstreamCall } from "../../../e2e/types.js";
import { getPromptServiceClient } from "../../../e2e/upstream-client.js";
import { mapSecret, mapSecretList } from "../../../tools/e2e/secret-metadata-transform.js";
import { buildSecretCreateCall, buildSecretListCall, buildSecretUpdateCall } from "../../../tools/e2e/secret-upstream.js";
import { SecretSourceEnum } from "../../../tools/e2e/secret-upstream-types.js";
import { MUGGLE_TEST_PREFIX } from "../../../tools/e2e/upstream-route-constants.js";
import type { IProjectSecretGateway } from "./secret-entry-types.js";

/**
 * The project's secrets through the prompt-service `/secrets` API, signed in with the stored Muggle credentials.
 * The upstream client logs only whether a request had a body, never the body.
 * @param correlationId - Correlation id sent with every call.
 * @returns The gateway.
 */
export function createProjectSecretGateway(correlationId: string): IProjectSecretGateway {
  const executeUpstream = async (upstreamCall: IUpstreamCall) =>
    getPromptServiceClient().execute(upstreamCall, await getCallerCredentialsAsync(), correlationId);

  return {
    readProjectName: async (projectId) => {
      const projectResponse = await executeUpstream({ method: "GET", path: `${MUGGLE_TEST_PREFIX}/projects/${projectId}` });
      const projectName = (projectResponse.data as { name?: unknown } | null)?.name;
      return typeof projectName === "string" && projectName !== "" ? projectName : projectId;
    },
    listSecretIdsByName: async (projectId) => {
      const secretList = mapSecretList(await executeUpstream(buildSecretListCall(projectId)));
      return new Map(secretList.map((secret) => [secret.secretName, secret.id]));
    },
    createSecret: async (secretToCreate) => {
      const createdSecret = mapSecret(
        await executeUpstream(buildSecretCreateCall({ ...secretToCreate, source: SecretSourceEnum.User })),
      );
      return createdSecret.id;
    },
    updateSecret: async (secretId, secretToUpdate) => {
      const updatedSecret = mapSecret(
        await executeUpstream(
          buildSecretUpdateCall({
            secretId: secretId,
            value: secretToUpdate.value,
            description: secretToUpdate.description,
          }),
        ),
      );
      return updatedSecret.id;
    },
  };
}
