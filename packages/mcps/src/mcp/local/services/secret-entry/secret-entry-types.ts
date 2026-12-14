import type { IBrowserOpenOptions, IBrowserOpenResult } from "../../../../shared/open-browser.js";
import type { ISecretSafeKeyStore } from "../secret-safe/secret-safe-types.js";

/** Overall outcome of one entry request. */
export enum SecretEntryStatus {
  Created = "created",
  Cancelled = "cancelled",
  TimedOut = "timed-out",
  Failed = "failed",
}

/** What a submit answers the page: every field stored, or some still to correct and resubmit. */
export enum SecretEntrySubmitStatus {
  Created = "created",
  Incomplete = "incomplete",
}

/** Outcome of storing one field. */
export enum SecretEntryFieldOutcome {
  Created = "created",
  Updated = "updated",
  Failed = "failed",
}

/** Where the form's values go. */
export enum SecretEntryDestination {
  /** The Muggle project's secrets, through the `/secrets` API. */
  Project = "project",
  /** The local safe on this machine. */
  Safe = "safe",
}

/** How the user supplies a field's value. */
export enum SecretEntryFieldSource {
  /** Typed into the form. */
  Typed = "typed",
  /** A key in a dotenv file the user names in the form; safe destination only. */
  File = "file",
}

/** How a field's value is shaped, checked and offered to autofill; a field without one is a generic secret. */
export enum SecretEntryFieldFormat {
  CardNumber = "card-number",
  CardExpiry = "card-expiry",
  CardSecurityCode = "card-security-code",
  CardholderName = "cardholder-name",
  PostalCode = "postal-code",
  SignInIdentifier = "sign-in-identifier",
  Password = "password",
  /** The setup key behind an authenticator app's codes; never offered to autofill. */
  AuthenticatorSecret = "authenticator-secret",
  /** Any value a person holds, such as an API key or a token; stored exactly as typed and never offered to autofill. */
  GenericSecret = "generic-secret",
}

/** What the page tells the person about where its values go. */
export enum SecretEntryPrivacyCue {
  /** Encrypted into the local safe on this computer. */
  LocalSafe = "local-safe",
  /** Sealed for one payment and never saved. */
  PaymentOnly = "payment-only",
  /** Sent over an encrypted connection to a project's secrets in Muggle AI. */
  ProjectCloud = "project-cloud",
}

/** Why a `failed` request failed before any field was stored. */
export enum SecretEntryFailureReason {
  /** No OS credential store could hold the safe's data key. */
  SafeUnavailable = "safe-unavailable",
  /** The browser could not be opened; the entry URL is returned for the user to open. */
  BrowserNotOpened = "browser-not-opened",
  /** The project or its secrets could not be read. */
  ProjectUnavailable = "project-unavailable",
}

/** One field the form collects. */
export interface ISecretEntryField {
  name: string;
  description: string;
  isMasked: boolean;
  source: SecretEntryFieldSource;
  /** File source only: a dotenv path suggested to the user, who can change it. */
  fileHint?: string;
  /** What the page calls the field; its name when absent. */
  label?: string;
  /** The form completes without it; the page marks it optional. */
  isOptional?: boolean;
  /** How the value is shaped and checked; a generic secret when absent. */
  format?: SecretEntryFieldFormat;
}

/** One entry request, as the MCP tool and the CLI both pass it. */
export interface ISecretEntryRequest {
  destination: SecretEntryDestination;
  /** Required for the project destination. */
  projectId?: string;
  purpose: string;
  fields: ISecretEntryField[];
  timeoutSeconds?: number;
  correlationId?: string;
}

/** Stored outcome of one field: metadata only, never a value. */
export interface ISecretEntryFieldResult {
  name: string;
  outcome: SecretEntryFieldOutcome;
  /** Project destination: the created or updated secret's id. */
  secretId?: string;
  /** Safe destination: `safe:<name>`. */
  ref?: string;
  /** Failed fields: taken from the upstream status or the file check, never from a submitted value. */
  error?: string;
}

/**
 * What the agent receives: metadata only.
 *
 * Output shape: `{ status: "created", destination: "project", projectId: "9a7b…", fields: [{ name: "devto_password", secretId: "5e1c…", outcome: "updated" }] }`
 */
export interface ISecretEntryResult {
  status: SecretEntryStatus;
  destination: SecretEntryDestination;
  projectId?: string;
  fields: ISecretEntryFieldResult[];
  reason?: SecretEntryFailureReason;
  /** Browser-not-opened only: the page for the user to open by hand. */
  entryUrl?: string;
  error?: string;
}

/** One field as the page submits it. */
export interface ISecretEntrySubmittedField {
  name: string;
  /** Typed source. */
  value?: string;
  /** File source: path of the dotenv file. */
  filePath?: string;
  /** File source: key to read from it. */
  fileKey?: string;
}

/** Stores the submitted fields and reports each one's outcome. */
export type SecretEntryFieldStorer = (submittedFields: ISecretEntrySubmittedField[]) => Promise<ISecretEntryFieldResult[]>;

/** Settled outcome of the entry server. */
export interface ISecretEntryServerOutcome {
  status: SecretEntryStatus;
  fields: ISecretEntryFieldResult[];
}

/** Inputs of the one-shot entry server. */
export interface ISecretEntryServerOptions {
  /** Field names the page may submit, in display order. */
  fieldNames: string[];
  /** Renders the page under the response's CSP nonce. */
  renderPage: (cspNonce: string) => string;
  storeFields: SecretEntryFieldStorer;
  timeoutMs: number;
  /** Answers with a saved entry the person picked instead of typing; true when it took the pick. */
  pickSavedEntry?: (entryName: string) => Promise<boolean>;
}

/** A running entry server. */
export interface ISecretEntryServer {
  /** Page URL carrying the token in its fragment; handed to the browser only. */
  entryUrl: string;
  /** Page URL without the token, safe to log. */
  displayUrl: string;
  port: number;
  /** Settles once: created, cancelled, timed out, or failed. The server stops itself when it settles. */
  outcome: Promise<ISecretEntryServerOutcome>;
  /** Stop early, settling as cancelled. */
  stop: () => Promise<void>;
}

/** A field as the page renders it. */
export interface ISecretEntryPageField extends ISecretEntryField {
  /** A project secret or safe entry with this name exists and will be replaced. */
  isReplacingExisting: boolean;
  /** Security code fields: the digits the card the payment uses takes. */
  securityCodeLength?: number;
}

/** One labelled line the page shows above the fields, such as a payment's amount. */
export interface ISecretEntryPageDetail {
  label: string;
  value: string;
}

/** A saved entry the page offers to pick instead of typing; metadata only. */
export interface ISecretEntryPageSavedEntry {
  name: string;
  hint: string;
}

/** What the page shows. */
export interface ISecretEntryPageModel {
  destination: SecretEntryDestination;
  /** Project name, or the safe's label. */
  targetLabel: string;
  purpose: string;
  fields: ISecretEntryPageField[];
  timeoutSeconds: number;
  privacyCue: SecretEntryPrivacyCue;
  /** The page's heading; the generic one when absent. */
  heading?: string;
  /** Where the values go, in place of the destination's own sentence. */
  notice?: string;
  details?: ISecretEntryPageDetail[];
  savedEntries?: ISecretEntryPageSavedEntry[];
  submitLabel?: string;
  /** What the page says once the entry completed. */
  completedMessage?: string;
}

/** Secret store a project destination writes to. */
export interface IProjectSecretGateway {
  readProjectName: (projectId: string) => Promise<string>;
  /** Existing secret ids keyed by secret name. */
  listSecretIdsByName: (projectId: string) => Promise<Map<string, string>>;
  createSecret: (secretToCreate: IProjectSecretWrite) => Promise<string>;
  updateSecret: (secretId: string, secretToUpdate: IProjectSecretWrite) => Promise<string>;
}

/** One secret written to a project. */
export interface IProjectSecretWrite {
  projectId: string;
  name: string;
  value: string;
  description: string;
}

/** What a destination resolved before the page is served. */
export interface IPreparedSecretEntryDestination {
  /** Project name, or the safe's label. */
  targetLabel: string;
  /** Names that already exist at the destination; the page warns before replacing them. */
  existingNames: Set<string>;
  storeFields: SecretEntryFieldStorer;
}

/** Collaborators of `requestSecretEntry`; tests replace them. */
export interface ISecretEntryDependencies {
  openBrowserUrl: (options: IBrowserOpenOptions) => Promise<IBrowserOpenResult>;
  createProjectSecretGateway: (correlationId: string) => IProjectSecretGateway;
  createKeyStore: () => ISecretSafeKeyStore;
}
