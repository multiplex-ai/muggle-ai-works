import { CARD_BRAND_PREFIXES } from "../../run-answer/run-answer-constants.js";
import { SecretEntryFieldFormat, SecretEntryPrivacyCue } from "../secret-entry-types.js";
import type { ICardBrandFormat, IFieldFormatInputAttributes, IFieldFormatRuleTable } from "./field-format-types.js";

/** Lengths, grouping and security code length of each brand `CARD_BRAND_PREFIXES` recognises, by brand. */
const CARD_BRAND_SHAPES: Record<string, Omit<ICardBrandFormat, "brand" | "prefixPattern">> = {
  Visa: { lengths: [13, 16, 19], groupSizes: [4, 4, 4, 4], securityCodeLength: 3 },
  Mastercard: { lengths: [16], groupSizes: [4, 4, 4, 4], securityCodeLength: 3 },
  Amex: { lengths: [15], groupSizes: [4, 6, 5], securityCodeLength: 4 },
  Discover: { lengths: [16, 19], groupSizes: [4, 4, 4, 4], securityCodeLength: 3 },
};

/** The rules every field format is shaped and checked by, on the page and in Works alike. */
export const FIELD_FORMAT_RULE_TABLE: IFieldFormatRuleTable = {
  cardBrands: CARD_BRAND_PREFIXES.map((cardBrand) => ({
    brand: cardBrand.brand,
    prefixPattern: cardBrand.pattern.source,
    ...CARD_BRAND_SHAPES[cardBrand.brand],
  })),
  unknownCardBrand: {
    brand: "Card",
    prefixPattern: "",
    lengths: [12, 13, 14, 15, 16, 17, 18, 19],
    groupSizes: [4, 4, 4, 4],
    securityCodeLength: 3,
  },
  postalCodePattern: "^[A-Za-z0-9 -]{3,10}$",
  emailPattern: "^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$",
  errorMessages: {
    digitsOnly: "Use digits only.",
    cardNumberIncomplete: "Enter the full card number.",
    cardNumberInvalid: "This card number is not valid. Check the digits.",
    expiryIncomplete: "Enter the expiry as MM/YY.",
    expiryMonth: "The month must be 01 to 12.",
    expiryPast: "This card has expired.",
    securityCodeLength: "Enter the {length}-digit security code.",
    postalCode: "Use 3 to 10 letters, digits, spaces or hyphens.",
    email: "Enter a valid email address.",
  },
};

/** The page's input for each format: type, phone keyboard, autofill token and longest accepted entry. */
export const FIELD_FORMAT_INPUT_ATTRIBUTES: Record<SecretEntryFieldFormat, IFieldFormatInputAttributes> = {
  [SecretEntryFieldFormat.CardNumber]: { type: "text", inputMode: "numeric", autocomplete: "cc-number", maxLength: 23 },
  [SecretEntryFieldFormat.CardExpiry]: { type: "text", inputMode: "numeric", autocomplete: "cc-exp", maxLength: 7 },
  [SecretEntryFieldFormat.CardSecurityCode]: { type: "password", inputMode: "numeric", autocomplete: "cc-csc", maxLength: 4 },
  [SecretEntryFieldFormat.CardholderName]: { type: "text", autocomplete: "cc-name" },
  [SecretEntryFieldFormat.PostalCode]: { type: "text", autocomplete: "postal-code", maxLength: 10 },
  [SecretEntryFieldFormat.SignInIdentifier]: { type: "text", inputMode: "email", autocomplete: "username" },
  [SecretEntryFieldFormat.Password]: { type: "password", autocomplete: "current-password" },
  [SecretEntryFieldFormat.AuthenticatorSecret]: { type: "password", autocomplete: "off" },
  [SecretEntryFieldFormat.GenericSecret]: { type: "text", autocomplete: "off" },
};

/** The one line at the top of the page naming where its values go. */
export const SECRET_ENTRY_PRIVACY_CUE_LINES: Record<SecretEntryPrivacyCue, string> = {
  [SecretEntryPrivacyCue.LocalSafe]: "Encrypted and stored only on this computer",
  [SecretEntryPrivacyCue.PaymentOnly]: "Encrypted and used for this payment only — never saved",
  [SecretEntryPrivacyCue.ProjectCloud]: "Sent encrypted to this project's secrets in Muggle AI — not stored on this computer",
};
