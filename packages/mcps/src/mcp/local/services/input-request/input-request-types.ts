import type { ISecretEntryFieldResult, SecretEntryFieldFormat } from "../secret-entry/secret-entry-types.js";
import type { InputRequestKindEnum, ISecretEntryMetadata } from "../studio-user-handover-types.js";

/** How Muggle Works has the person answer an input request. */
export enum InputRequestAnswerWayEnum {
  /** The calling host showed its own form and Works passed the answer on. */
  HostForm = "host_form",
  /** The coding agent asks in its chat and answers with the respond tool. */
  Chat = "chat",
  /** The person gives the values in Works' local secret entry page, outside the chat. */
  SecretEntry = "secret_entry",
}

/**
 * What an input request asks, as Works shows it: metadata only, never a value.
 *
 * Output shape: `{ kind: "account", stepNumber: 3, prompt: "Sign in to x.com", site: "x.com", fieldNames: ["identifier", "password", "authenticatorSecret"], savedEntries: [{ name: "account_x_com", … }] }`
 */
export interface IInputRequestView {
  kind: InputRequestKindEnum;
  stepNumber: number;
  /** The run's own sentence, shown word for word. */
  prompt: string;
  /** The exact content to confirm; a payment's amount. */
  content?: string;
  /** Where the content goes, where a code was sent; a payment's payee. */
  destination?: string;
  /** The site an account or card belongs to. */
  site?: string;
  /** The page as it was when the wait started. */
  screenshotPath?: string;
  /** The fields the secret entry asks for; empty for a confirmation or text. */
  fieldNames: string[];
  /** The local safe's entries of the requested kind for the site, which the person can pick. */
  savedEntries: ISecretEntryMetadata[];
  /** A payment confirmation's card, by its hint. */
  cardHint?: string;
  /** A payment confirmation: the digits its card's security code takes. */
  cardSecurityCodeLength?: number;
}

/**
 * How Works presented an input request, and what came of it so far.
 *
 * Output shape: `{ answerWay: "secret_entry", view: { … }, entryUrl: "http://127.0.0.1:53121/#…", isBrowserOpened: true }`
 */
export interface IInputRequestPresentation {
  answerWay: InputRequestAnswerWayEnum;
  view: IInputRequestView;
  /** Host form: how the wait ended, or that Studio has not confirmed the answer yet. */
  outcomeLine?: string;
  /** Secret entry: the page the person follows to answer. */
  entryUrl?: string;
  /** Secret entry: whether Works opened the page in the person's browser. */
  isBrowserOpened?: boolean;
  /** Secret entry: why the page could not be served. */
  failureMessage?: string;
}

/** How the secret entry page shows one field of an input request. */
export interface IInputRequestEntryFieldSpec {
  label: string;
  description: string;
  isMasked: boolean;
  isOptional: boolean;
  format: SecretEntryFieldFormat;
}

/**
 * What Works makes of an input request's submitted values: per-field failures, or every value in its canonical form.
 *
 * Output shape: `{ failedFields: [], canonicalValues: { number: "4242424242424242", expiry: "08/29", cardholderName: "Stan", billingPostalCode: "94107" } }`
 */
export interface IInputRequestFieldCheck {
  failedFields: ISecretEntryFieldResult[];
  /** Every requested field's value, canonical; empty when any field failed. */
  canonicalValues: Record<string, string>;
}

/**
 * The secret entry page serving one input request.
 *
 * Output shape: `{ entryUrl: "http://127.0.0.1:53121/#…", isBrowserOpened: true }`
 */
export interface IInputRequestSecretEntryPage {
  entryUrl: string;
  isBrowserOpened: boolean;
}
