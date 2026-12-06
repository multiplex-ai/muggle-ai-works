/** Who supplied a secret's value, as the `/secrets` API records it. */
export enum SecretSourceEnum {
  User = "user",
  Agent = "agent",
}

/** Fields of the `/secrets` create call. */
export interface ISecretCreateCallInput {
  projectId: string;
  name: string;
  value: string;
  description: string;
  source?: SecretSourceEnum | `${SecretSourceEnum}`;
}

/** Fields of the `/secrets/:id` update call; omitted fields stay unchanged. */
export interface ISecretUpdateCallInput {
  secretId: string;
  name?: string;
  value?: string;
  description?: string;
}
