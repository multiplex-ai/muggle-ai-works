/** Options accepted by `muggle secret enter`. */
export interface ISecretEnterCommandOptions {
  /** Project the secrets belong to; required for the project destination. */
  project?: string;
  /** `project` (default) or `safe`. */
  destination?: string;
  /** Why the secrets are needed, shown on the form. */
  purpose: string;
  /** Field specs, each `<name>=<description>[:masked][:file]`. */
  field: string[];
  /** Seconds to wait for the user. */
  timeout?: string;
}
