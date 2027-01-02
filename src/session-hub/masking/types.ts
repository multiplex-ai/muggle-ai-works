/** Kind of secret a mask names, so the reader sees what was there without its value. */
export enum SecretKind {
  AnthropicKey = "anthropic-key",
  OpenAiKey = "openai-key",
  GithubToken = "github-token",
  AwsAccessKey = "aws-access-key",
  SlackToken = "slack-token",
  GoogleApiKey = "google-api-key",
  StripeKey = "stripe-key",
  PrivateKey = "private-key",
  Jwt = "jwt",
  BearerToken = "bearer-token",
  ConnectionPassword = "connection-password",
  AssignedSecret = "assigned-secret",
}

/** One secret shape: the whole match is masked unless `keptGroupCount` leading groups are kept. */
export interface SecretPattern {
  kind: SecretKind;
  pattern: RegExp;
  keptGroupCount: number;
}
