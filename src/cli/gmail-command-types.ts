/**
 * Types for the `muggle gmail` command group (connect, connections, disconnect).
 */

import type {
  IGmailClientConfig,
  IGmailConnectResult,
  IGmailGrantSummary,
} from "../../packages/mcps/src/index.js";

/** Flags for `muggle gmail connect`. */
export interface IGmailConnectCommandOptions {
  /** Muggle Test project id to connect an inbox for. */
  project?: string;
  /** BYO Google OAuth client id, if not prompted. */
  clientId?: string;
  /** BYO Google OAuth client secret, if not prompted. */
  clientSecret?: string;
}

/** Flags for `muggle gmail disconnect`. */
export interface IGmailDisconnectCommandOptions {
  /** Muggle Test project id whose grant to remove. */
  project?: string;
}

/** Hidden/visible terminal prompts. */
export interface IGmailPrompter {
  /** Ask a question with the answer echoed. */
  ask: (question: string) => Promise<string>;
  /** Ask a question with the answer hidden. */
  askHidden: (question: string) => Promise<string>;
  /** Close the prompt stream. */
  close: () => void;
}

/** Seams for `muggle gmail connect`, defaulted to the real implementations. */
export interface IGmailConnectDeps {
  /** Runs the consent flow and stores the grant. */
  completeConnect: (params: {
    projectId: string;
    clientConfig: IGmailClientConfig;
    onConsentUrl?: (consentUrl: string) => void;
  }) => Promise<IGmailConnectResult>;
  /** Reads any previously stored BYO client. */
  readClientConfig: () => Promise<IGmailClientConfig | undefined>;
  /** Whether stdin is an interactive terminal. */
  isInteractive: boolean;
  /** Prompts for the BYO client; resolves undefined when cancelled. */
  promptClientConfig: () => Promise<IGmailClientConfig | undefined>;
  /** Standard output sink. */
  log: (line: string) => void;
  /** Error output sink. */
  logError: (line: string) => void;
}

/** Seams for `muggle gmail connections`. */
export interface IGmailConnectionsDeps {
  /** Lists stored grants. */
  listGrants: () => Promise<IGmailGrantSummary[]>;
  /** Masks an email for display. */
  maskEmail: (emailAddress: string) => string;
  /** Standard output sink. */
  log: (line: string) => void;
}

/** Seams for `muggle gmail disconnect`. */
export interface IGmailDisconnectDeps {
  /** Removes a project's grant; returns whether one existed. */
  deleteGrant: (projectId: string) => Promise<boolean>;
  /** Standard output sink. */
  log: (line: string) => void;
  /** Error output sink. */
  logError: (line: string) => void;
}
