/** How one card brand's numbers are recognised, grouped and checked. Patterns are regex sources so the page can embed them. */
export interface ICardBrandFormat {
  brand: string;
  prefixPattern: string;
  /** Digit counts a number of this brand may have. */
  lengths: number[];
  /** Digits per display group, in order; groups past the list repeat its last size. */
  groupSizes: number[];
  securityCodeLength: number;
}

/** The error a person reads next to a field that fails its check. */
export interface IFieldFormatErrorMessages {
  digitsOnly: string;
  cardNumberIncomplete: string;
  cardNumberInvalid: string;
  expiryIncomplete: string;
  expiryMonth: string;
  expiryPast: string;
  /** `{length}` stands for the digits the card takes. */
  securityCodeLength: string;
  postalCode: string;
  email: string;
}

/** Everything the format rules read, as plain data: the server passes it in, the page embeds it as JSON. */
export interface IFieldFormatRuleTable {
  cardBrands: ICardBrandFormat[];
  /** A number whose prefix matches no brand. */
  unknownCardBrand: ICardBrandFormat;
  postalCodePattern: string;
  emailPattern: string;
  errorMessages: IFieldFormatErrorMessages;
}

/** What a rule needs besides the typed value: today's month, and the security code length of the card in use. */
export interface IFieldFormatContext {
  nowYear: number;
  /** 1 to 12. */
  nowMonth: number;
  securityCodeLength?: number;
}

/**
 * One value as a format rule sees it.
 *
 * Output shape: `{ isValid: true, canonicalValue: "4242424242424242", displayValue: "4242 4242 4242 4242", errorMessage: "" }`
 */
export interface IFieldFormatCheck {
  isValid: boolean;
  /** What Works stores and the run receives. */
  canonicalValue: string;
  /** What the page shows in the field as it is typed. */
  displayValue: string;
  /** Empty when valid. */
  errorMessage: string;
}

/** A format rule: self-contained, so the page can embed its source. */
export type FieldFormatRule = (typedValue: string, ruleTable: IFieldFormatRuleTable, context: IFieldFormatContext) => IFieldFormatCheck;

/** How the page's input for a format is typed, keyed and offered to autofill. */
export interface IFieldFormatInputAttributes {
  type: string;
  /** The phone keyboard; omitted for plain text. */
  inputMode?: string;
  autocomplete: string;
  maxLength?: number;
}
