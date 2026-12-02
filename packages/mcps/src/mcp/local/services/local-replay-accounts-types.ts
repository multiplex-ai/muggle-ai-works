/**
 * The prompt-service's answer to binding a local replay's accounts.
 *
 * Output shape: `{ actionScriptSteps: [...], secretIdReplacements: { "secret-email-v1": "secret-email-v2" } }`.
 */
export interface ILocalReplayAccountsResponse {
  /** The recorded steps with every swapped secret replaced; the recorded steps when nothing is swapped. */
  actionScriptSteps: unknown[];
  /** Each recorded secret id mapped to the secret id this run types instead. */
  secretIdReplacements: Record<string, string>;
}

/** What a local replay needs to bind its accounts before it launches Studio. */
export interface ILocalReplayAccountsRequest {
  projectId: string;
  testCaseId: string;
  testScriptId: string;
  /** The recorded steps, replayed unchanged when the backend cannot bind the accounts. */
  recordedActionScript: unknown[];
  correlationId: string;
}
