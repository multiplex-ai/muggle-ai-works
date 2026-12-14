import { SECRET_ENTRY_FIELD_NAMES } from "../run-answer/run-answer-constants.js";
import { resolveCardSecurityCodeLength } from "../secret-entry/field-format/check-field-format.js";
import {
  InputRequestKindEnum,
  type IRunUserHandover,
  type ISecretEntryMetadata,
} from "../studio-user-handover-types.js";
import { PAYMENT_SECURITY_CODE_FIELD_NAME, SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND } from "./input-request-constants.js";
import type { IInputRequestView } from "./input-request-types.js";

function resolveEntryFieldNames(kind: InputRequestKindEnum): string[] {
  const entryKind = SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND[kind];
  if (entryKind !== undefined) return SECRET_ENTRY_FIELD_NAMES[entryKind];
  return kind === InputRequestKindEnum.PaymentConfirmation ? [PAYMENT_SECURITY_CODE_FIELD_NAME] : [];
}

/**
 * Build what Works shows for a waiting input request: the prompt and its details, the screenshot, the fields a secret
 * entry asks for, the saved entries of that kind for the site, and a payment's card by its hint with the length of its
 * security code.
 *
 * @param params.userHandover - The waiting record; it carries the input request.
 * @param params.savedEntries - The local safe's accounts and cards, metadata only.
 * @returns The view.
 * @throws Error when the wait is not an input request.
 */
export function buildInputRequestView(params: {
  userHandover: IRunUserHandover;
  savedEntries: ISecretEntryMetadata[];
}): IInputRequestView {
  const { userHandover } = params;
  const inputRequest = userHandover.inputRequest;
  if (inputRequest === undefined) throw new Error(`The wait at step ${userHandover.stepNumber} is not an input request.`);
  const entryKind = SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND[inputRequest.kind];
  const requestedSite = inputRequest.site?.toLowerCase();
  const isPaymentConfirmation = inputRequest.kind === InputRequestKindEnum.PaymentConfirmation;
  const cardHint = isPaymentConfirmation
    ? params.savedEntries.find((savedEntry) => savedEntry.name === inputRequest.entryName)?.hint
    : undefined;
  return {
    kind: inputRequest.kind,
    stepNumber: userHandover.stepNumber,
    prompt: inputRequest.prompt,
    ...(inputRequest.content !== undefined ? { content: inputRequest.content } : {}),
    ...(inputRequest.destination !== undefined ? { destination: inputRequest.destination } : {}),
    ...(inputRequest.site !== undefined ? { site: inputRequest.site } : {}),
    ...(userHandover.screenshotPath !== undefined ? { screenshotPath: userHandover.screenshotPath } : {}),
    fieldNames: resolveEntryFieldNames(inputRequest.kind),
    savedEntries:
      entryKind === undefined || requestedSite === undefined
        ? []
        : params.savedEntries.filter(
            (savedEntry) => savedEntry.kind === entryKind && savedEntry.site.toLowerCase() === requestedSite,
          ),
    ...(cardHint !== undefined ? { cardHint: cardHint } : {}),
    ...(isPaymentConfirmation ? { cardSecurityCodeLength: resolveCardSecurityCodeLength(cardHint) } : {}),
  };
}
