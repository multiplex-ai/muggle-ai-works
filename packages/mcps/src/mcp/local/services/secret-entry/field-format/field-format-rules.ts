import type { IFieldFormatCheck, IFieldFormatContext, IFieldFormatRuleTable } from "./field-format-types.js";

// Each rule reads only its parameters and declares no inner functions: the page embeds these functions' own source,
// so the browser and Works run the same code.

/**
 * Shape a card number into its brand's digit groups and check its length and Luhn checksum.
 * @param typedValue - The number as typed, with or without separators.
 * @param ruleTable - Brands, lengths and error copy.
 * @param _context - Unused; every rule takes the same parameters.
 * @returns The check; the canonical value is digits only.
 */
export function checkCardNumber(
  typedValue: string,
  ruleTable: IFieldFormatRuleTable,
  _context: IFieldFormatContext,
): IFieldFormatCheck {
  const allDigits = typedValue.replace(/\D/g, "");
  let cardBrand = ruleTable.unknownCardBrand;
  for (const candidateBrand of ruleTable.cardBrands) {
    if (new RegExp(candidateBrand.prefixPattern).test(allDigits)) {
      cardBrand = candidateBrand;
      break;
    }
  }
  const shownDigits = allDigits.slice(0, Math.max(...cardBrand.lengths));
  const displayGroups: string[] = [];
  let groupStart = 0;
  for (let groupIndex = 0; groupStart < shownDigits.length; groupIndex += 1) {
    const groupSize = cardBrand.groupSizes[Math.min(groupIndex, cardBrand.groupSizes.length - 1)];
    displayGroups.push(shownDigits.slice(groupStart, groupStart + groupSize));
    groupStart += groupSize;
  }
  let luhnSum = 0;
  for (let offsetFromEnd = 0; offsetFromEnd < allDigits.length; offsetFromEnd += 1) {
    let digitValue = Number(allDigits[allDigits.length - 1 - offsetFromEnd]);
    if (offsetFromEnd % 2 === 1) {
      digitValue *= 2;
      if (digitValue > 9) digitValue -= 9;
    }
    luhnSum += digitValue;
  }
  let errorMessage = "";
  if (/[^\d\s-]/.test(typedValue)) errorMessage = ruleTable.errorMessages.digitsOnly;
  else if (!cardBrand.lengths.includes(allDigits.length)) errorMessage = ruleTable.errorMessages.cardNumberIncomplete;
  else if (luhnSum % 10 !== 0) errorMessage = ruleTable.errorMessages.cardNumberInvalid;
  return {
    isValid: errorMessage === "",
    canonicalValue: allDigits,
    displayValue: displayGroups.join(" "),
    errorMessage: errorMessage,
  };
}

/**
 * Shape an expiry as MM/YY, inserting the slash after the month, and check the month and that it has not passed.
 * A lone first digit above 1 is a month, so `9` reads as `09/`; a four-digit year keeps its last two digits.
 * @param typedValue - The expiry as typed, such as `8/29`, `0829` or `08/2029`.
 * @param ruleTable - Error copy.
 * @param context - Today's year and month; a card is valid through the end of its month.
 * @returns The check; the canonical value is MM/YY.
 */
export function checkCardExpiry(
  typedValue: string,
  ruleTable: IFieldFormatRuleTable,
  context: IFieldFormatContext,
): IFieldFormatCheck {
  const slashIndex = typedValue.indexOf("/");
  let monthDigits: string;
  let yearDigits: string;
  if (slashIndex >= 0) {
    monthDigits = typedValue.slice(0, slashIndex).replace(/\D/g, "");
    yearDigits = typedValue.slice(slashIndex + 1).replace(/\D/g, "");
    if (monthDigits.length === 1) monthDigits = `0${monthDigits}`;
  } else {
    let allDigits = typedValue.replace(/\D/g, "");
    if (allDigits.length > 0 && allDigits[0] > "1") allDigits = `0${allDigits}`;
    monthDigits = allDigits.slice(0, 2);
    yearDigits = allDigits.slice(2);
  }
  monthDigits = monthDigits.slice(0, 2);
  yearDigits = yearDigits.length === 4 && yearDigits.startsWith("20") ? yearDigits.slice(2) : yearDigits.slice(0, 2);
  const displayValue = monthDigits.length === 2 ? `${monthDigits}/${yearDigits}` : monthDigits;
  const expiryMonth = Number(monthDigits);
  const expiryYear = 2000 + Number(yearDigits);
  let errorMessage = "";
  if (monthDigits.length !== 2 || yearDigits.length !== 2) errorMessage = ruleTable.errorMessages.expiryIncomplete;
  else if (expiryMonth < 1 || expiryMonth > 12) errorMessage = ruleTable.errorMessages.expiryMonth;
  else if (expiryYear < context.nowYear || (expiryYear === context.nowYear && expiryMonth < context.nowMonth)) {
    errorMessage = ruleTable.errorMessages.expiryPast;
  }
  return {
    isValid: errorMessage === "",
    canonicalValue: displayValue,
    displayValue: displayValue,
    errorMessage: errorMessage,
  };
}

/**
 * Check a security code: digits only, exactly as many as the card in use takes.
 * @param typedValue - The code as typed.
 * @param ruleTable - Error copy, and the length when the card is unknown.
 * @param context - The card's security code length.
 * @returns The check; the canonical value is digits only.
 */
export function checkCardSecurityCode(
  typedValue: string,
  ruleTable: IFieldFormatRuleTable,
  context: IFieldFormatContext,
): IFieldFormatCheck {
  const requiredLength = context.securityCodeLength ?? ruleTable.unknownCardBrand.securityCodeLength;
  const allDigits = typedValue.replace(/\D/g, "");
  let errorMessage = "";
  if (/\D/.test(typedValue)) errorMessage = ruleTable.errorMessages.digitsOnly;
  else if (allDigits.length !== requiredLength) {
    errorMessage = ruleTable.errorMessages.securityCodeLength.replace("{length}", String(requiredLength));
  }
  return {
    isValid: errorMessage === "",
    canonicalValue: allDigits,
    displayValue: allDigits.slice(0, requiredLength),
    errorMessage: errorMessage,
  };
}

/**
 * Check a billing postal code: letters, digits, spaces and hyphens, 3 to 10 characters.
 * @param typedValue - The code as typed.
 * @param ruleTable - The pattern and error copy.
 * @param _context - Unused; every rule takes the same parameters.
 * @returns The check; the canonical value is trimmed.
 */
export function checkPostalCode(
  typedValue: string,
  ruleTable: IFieldFormatRuleTable,
  _context: IFieldFormatContext,
): IFieldFormatCheck {
  const canonicalValue = typedValue.trim();
  const isValid = new RegExp(ruleTable.postalCodePattern).test(canonicalValue);
  return {
    isValid: isValid,
    canonicalValue: canonicalValue,
    displayValue: typedValue.replace(/[^A-Za-z0-9 -]/g, ""),
    errorMessage: isValid ? "" : ruleTable.errorMessages.postalCode,
  };
}

/**
 * Check a sign-in identifier: one containing "@" must read as an email address; a username is taken as typed.
 * @param typedValue - The identifier as typed.
 * @param ruleTable - The email pattern and error copy.
 * @param _context - Unused; every rule takes the same parameters.
 * @returns The check; the canonical value is trimmed.
 */
export function checkSignInIdentifier(
  typedValue: string,
  ruleTable: IFieldFormatRuleTable,
  _context: IFieldFormatContext,
): IFieldFormatCheck {
  const canonicalValue = typedValue.trim();
  const isEmailValid = !canonicalValue.includes("@") || new RegExp(ruleTable.emailPattern).test(canonicalValue);
  return {
    isValid: canonicalValue !== "" && isEmailValid,
    canonicalValue: canonicalValue,
    displayValue: typedValue,
    errorMessage: isEmailValid ? "" : ruleTable.errorMessages.email,
  };
}
