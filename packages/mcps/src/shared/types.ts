/**
 * Shared type definitions for @muggleai/works.
 */

import { ElectronAppReleaseStream, RuntimeTarget } from "./runtime-target-types.js";

/**
 * Checksums for electron-app binaries by platform.
 */
export interface IMuggleConfigChecksums {
  /** macOS ARM64 (Apple Silicon) checksum. */
  "darwin-arm64"?: string;
  /** macOS x64 (Intel) checksum. */
  "darwin-x64"?: string;
  /** Windows x64 checksum. */
  "win32-x64"?: string;
  /** Linux x64 checksum. */
  "linux-x64"?: string;
}

/**
 * Muggle Test config from package.json.
 */
export interface IMuggleConfig {
  /** Electron app version. */
  electronAppVersion: string;
  /** Download base URL for electron-app binaries. */
  downloadBaseUrl: string;
  /** SHA256 checksums for each platform binary, keyed by electron-app release stream. */
  checksumsByStream?: Partial<Record<ElectronAppReleaseStream, IMuggleConfigChecksums>>;
  /** Default runtime target baked into the package at build/publish time. */
  runtimeTargetDefault?: RuntimeTarget;
  /** First electron-app version published with a Sigstore signature. */
  electronAppSignedFromVersion?: string;
  /** Certificate subject a release signature must carry to be trusted. */
  signerIdentityUri?: string;
}

/**
 * Auth0 configuration for device code flow.
 */
export interface IAuth0Config {
  /** Auth0 domain (e.g., login.muggle-ai.com). */
  domain: string;
  /** Auth0 client ID for device code grant. */
  clientId: string;
  /** Auth0 API audience. */
  audience: string;
  /** OAuth scopes to request. */
  scope: string;
}

/**
 * Stored credentials from device code authentication.
 */
export interface IStoredCredentials {
  /** Access token for API calls. */
  accessToken: string;
  /** Token expiration timestamp (ISO string). */
  expiresAt: string;
  /** User ID. */
  userId?: string;
  /** User email. */
  email?: string;
  /** API key (if created). */
  apiKey?: string;
  /** API key ID (if created). */
  apiKeyId?: string;
}

/**
 * Configuration for cloud E2E acceptance gateway (muggle-remote-* tools) operations.
 */
export interface IE2eConfig {
  /** Base URL of the prompt service backend. */
  promptServiceBaseUrl: string;
  /** Request timeout in milliseconds. */
  requestTimeoutMs: number;
  /** Workflow timeout in milliseconds. */
  workflowTimeoutMs: number;
}

/**
 * Configuration for local E2E acceptance execution operations.
 */
export interface ILocalQaConfig {
  /** Base URL of the local web-service. */
  webServiceUrl: string;
  /** Base URL of the prompt service (for cloud sync). */
  promptServiceUrl: string;
  /** Path to data directory. */
  dataDir: string;
  /** Path to sessions directory. */
  sessionsDir: string;
  /** Path to projects directory. */
  projectsDir: string;
  /** Path to temp directory. */
  tempDir: string;
  /** Path to API key file (long-lived API key storage). */
  apiKeyFilePath: string;
  /** Path to OAuth session file (OAuth tokens with refresh). */
  oauthSessionFilePath: string;
  /** Path to web-service entry point (null if not found). */
  webServicePath: string | null;
  /** Path to web-service PID file. */
  webServicePidFile: string;
  /** Auth0 configuration for local auth. */
  auth0: ILocalAuth0Config;
}

/**
 * Auth0 configuration for local auth (with scopes array).
 */
export interface ILocalAuth0Config {
  /** Auth0 domain. */
  domain: string;
  /** Auth0 client ID. */
  clientId: string;
  /** Auth0 audience. */
  audience: string;
  /** OAuth scopes to request (as array). */
  scopes: string[];
}

/**
 * Unified configuration for @muggleai/works.
 */
export interface IConfig {
  /** Server name for MCP protocol. */
  serverName: string;
  /** Server version. */
  serverVersion: string;
  /** Log level. */
  logLevel: string;
  /** Auth0 configuration. */
  auth0: IAuth0Config;
  /** Cloud E2E acceptance gateway configuration (muggle-remote-* tools). */
  e2e: IE2eConfig;
  /** Local E2E acceptance execution configuration. */
  localQa: ILocalQaConfig;
}

/**
 * Caller credentials for API requests.
 */
export interface ICallerCredentials {
  /** Bearer token (from device code flow or config). */
  bearerToken?: string;
  /** API key (from device code flow or config). */
  apiKey?: string;
}

/**
 * Device code flow response from Auth0.
 */
export interface IDeviceCodeResponse {
  /** Device code for polling. */
  deviceCode: string;
  /** User-visible code to enter. */
  userCode: string;
  /** URL for user to visit. */
  verificationUri: string;
  /** URL with code pre-filled. */
  verificationUriComplete: string;
  /** Seconds until code expires. */
  expiresIn: number;
  /** Polling interval in seconds. */
  interval: number;
  /** Whether browser was successfully opened. */
  browserOpened: boolean;
  /** Error message if browser failed to open. */
  browserOpenError?: string;
}

/**
 * Device code poll response.
 */
export interface IDeviceCodePollResponse {
  /** Poll status. */
  status: "authorized" | "authorization_pending" | "slow_down" | "expired_token" | "access_denied";
  /** Access token (when authorized). */
  accessToken?: string;
  /** Token type (when authorized). */
  tokenType?: string;
  /** Token expiry in seconds (when authorized). */
  expiresIn?: number;
  /** Error code (when not authorized). */
  error?: string;
  /** Error description (when not authorized). */
  errorDescription?: string;
}

/**
 * MCP tool result structure.
 */
export interface IMcpToolResult {
  /** Result content (text). */
  content: string;
  /** Whether this is an error result. */
  isError?: boolean;
  /** Structured data forwarded to the MCP wire as `structuredContent` when it is a plain object. */
  data?: unknown;
}

/**
 * Sends the host that called a tool one progress update with a human-readable message. Never rejects: a host that
 * cannot take the update must not fail the tool.
 */
export type ToolProgressReporter = (progressMessage: string) => Promise<void>;

/** How the person closed a form the calling host showed. */
export enum HostFormActionEnum {
  /** Submitted the form: a yes, or the values entered. */
  Accept = "accept",
  /** Declined it: a no. */
  Decline = "decline",
  /** Dismissed it without choosing. */
  Cancel = "cancel",
}

/** One text field of a host form. */
export interface IHostFormTextField {
  title: string;
  description: string;
}

/**
 * A form for the calling host to show the person, through MCP elicitation.
 *
 * Output shape: `{ message: "Publish this post?
Content: Launch day!", textFields: {}, timeoutMs: 1800000 }`
 */
export interface IHostFormRequest {
  /** What the person reads above the form. */
  message: string;
  /** Text fields by name; empty for a yes-or-no form. */
  textFields: Record<string, IHostFormTextField>;
  /** How long the host may keep the form open. */
  timeoutMs: number;
  /** Aborts the form, such as when the wait it answers has ended. */
  abortSignal?: AbortSignal;
}

/**
 * How the person answered a host form.
 *
 * Output shape: `{ action: "accept", textValues: { value: "482913" } }`
 */
export interface IHostFormReply {
  action: HostFormActionEnum;
  /** The text the person entered, by field name; empty unless accepted. */
  textValues: Record<string, string>;
}

/**
 * Asks the calling host to show the person a form and returns their answer. Rejects when the host fails, times out or
 * the form is aborted.
 */
export type HostFormRequester = (hostForm: IHostFormRequest) => Promise<IHostFormReply>;

/**
 * MCP tool definition.
 */
export interface IMcpTool {
  /** Tool name. */
  name: string;
  /** Tool description. */
  description: string;
  /** Input schema (Zod schema). */
  inputSchema: unknown;
  /** Whether tool requires authentication (default: true for cloud E2E acceptance tools). */
  requiresAuth?: boolean;
  /**
   * Whether the tool's object `data` is also sent as MCP structuredContent. Hosts such as Claude Code show the
   * model structuredContent in place of the text, so only a tool whose caller reads the structured result opts in.
   */
  isStructuredContentForwarded?: boolean;
  /**
   * Execute the tool; `reportProgress` is given only when the call asked for progress updates, and `requestHostForm`
   * only when the host declared it can show forms.
   */
  execute: (params: {
    input: unknown;
    correlationId: string;
    reportProgress?: ToolProgressReporter;
    requestHostForm?: HostFormRequester;
  }) => Promise<IMcpToolResult>;
}
