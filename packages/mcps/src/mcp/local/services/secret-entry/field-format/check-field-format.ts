import { SecretEntryFieldFormat } from "../secret-entry-types.js";
import { FIELD_FORMAT_RULE_TABLE } from "./field-format-constants.js";
import {
  checkCardExpiry,
  checkCardNumber,
  checkCardSecurityCode,
  checkPostalCode,
  checkSignInIdentifier,
} from "./field-format-rules.js";
import type { FieldFormatRule, IFieldFormatCheck, IFieldFormatContext } from "./field-format-types.js";

/**
 * The rule that shapes and checks a format.
 * @param format - The field's format.
 * @returns The rule, or undefined for a format taken as typed (name, password, authenticator key, generic secret).
 */
export function resolveFieldFormatRule(format: SecretEntryFieldFormat): FieldFormatRule | undefined {
  switch (format) {
    case SecretEntryFieldFormat.CardNumber:
      return checkCardNumber;
    case SecretEntryFieldFormat.CardExpiry:
      return checkCardExpiry;
    case SecretEntryFieldFormat.CardSecurityCode:
      return checkCardSecurityCode;
    case SecretEntryFieldFormat.PostalCode:
      return checkPostalCode;
    case SecretEntryFieldFormat.SignInIdentifier:
      return checkSignInIdentifier;
    default:
      return undefined;
  }
}

/**
 * The security code length of a saved card, read from the brand its hint starts with.
 * @param cardHint - The card's hint, such as `Amex ••• 0005`; undefined when the payment names no saved card.
 * @returns 4 for American Express, 3 for any other or unknown card.
 */
export function resolveCardSecurityCodeLength(cardHint: string | undefined): number {
  const cardBrand = FIELD_FORMAT_RULE_TABLE.cardBrands.find(
    (candidateBrand) => cardHint !== undefined && cardHint.startsWith(`${candidateBrand.brand} `),
  );
  return (cardBrand ?? FIELD_FORMAT_RULE_TABLE.unknownCardBrand).securityCodeLength;
}

/**
 * The context the rules read, for a moment in time and the card a payment uses.
 * @param now - The moment an expiry is judged against.
 * @param securityCodeLength - The security code length of the card in use, when known.
 * @returns The context.
 */
export function buildFieldFormatContext(now: Date, securityCodeLength?: number): IFieldFormatContext {
  return {
    nowYear: now.getFullYear(),
    nowMonth: now.getMonth() + 1,
    ...(securityCodeLength !== undefined ? { securityCodeLength: securityCodeLength } : {}),
  };
}

/**
 * Check a value Works received against its field's format, the same rule the page ran as it was typed.
 * @param format - The field's format.
 * @param typedValue - The value as submitted.
 * @param context - Today's month and the card's security code length.
 * @returns The check; a format taken as typed is always valid and keeps the value unchanged.
 */
export function checkFieldFormat(
  format: SecretEntryFieldFormat,
  typedValue: string,
  context: IFieldFormatContext,
): IFieldFormatCheck {
  const formatRule = resolveFieldFormatRule(format);
  if (formatRule === undefined) {
    return { isValid: true, canonicalValue: typedValue, displayValue: typedValue, errorMessage: "" };
  }
  return formatRule(typedValue, FIELD_FORMAT_RULE_TABLE, context);
}

/**
 * The page's copy of the rules: the rule table as JSON and each rule's own source, keyed by format.
 * @returns Script text declaring `fieldFormatRuleTable` and `fieldFormatChecks`.
 */
export function renderFieldFormatScript(): string {
  const ruleEntries = Object.values(SecretEntryFieldFormat).flatMap((format) => {
    const formatRule = resolveFieldFormatRule(format);
    return formatRule === undefined ? [] : [`  ${JSON.stringify(format)}: ${formatRule.toString()}`];
  });
  const ruleTableJson = JSON.stringify(FIELD_FORMAT_RULE_TABLE).replace(/</g, "\\u003c");
  return `var fieldFormatRuleTable = ${ruleTableJson};
var fieldFormatChecks = {
${ruleEntries.join(",\n")}
};`;
}
