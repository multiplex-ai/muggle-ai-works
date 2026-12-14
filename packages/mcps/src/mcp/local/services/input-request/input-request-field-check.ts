import { buildFieldFormatContext, checkFieldFormat } from "../secret-entry/field-format/check-field-format.js";
import { SECRET_ENTRY_EMPTY_VALUE_ERROR } from "../secret-entry/secret-entry-constants.js";
import { SecretEntryFieldOutcome, type ISecretEntrySubmittedField } from "../secret-entry/secret-entry-types.js";
import { INPUT_REQUEST_ENTRY_FIELD_SPECS } from "./input-request-constants.js";
import type { IInputRequestFieldCheck, IInputRequestView } from "./input-request-types.js";

/**
 * Check every value submitted for an input request against its field's format, whatever shaped it: the page, an older
 * page or a script. A required field left empty or a value that fails its format fails with the reason; when none fails,
 * every value comes back canonical (card number as digits, expiry as MM/YY, security code as digits).
 *
 * @param params.view - The request's view: its fields and, for a payment, its card's security code length.
 * @param params.submittedFields - The values as submitted.
 * @param params.now - The moment an expiry is judged against.
 * @returns The failures, or the canonical values.
 */
export function checkInputRequestFields(params: {
  view: IInputRequestView;
  submittedFields: ISecretEntrySubmittedField[];
  now: Date;
}): IInputRequestFieldCheck {
  const submittedValues = new Map(
    params.submittedFields.map((submittedField) => [submittedField.name, submittedField.value ?? ""]),
  );
  const formatContext = buildFieldFormatContext(params.now, params.view.cardSecurityCodeLength);
  const failedFields: IInputRequestFieldCheck["failedFields"] = [];
  const canonicalValues: Record<string, string> = {};
  for (const fieldName of params.view.fieldNames) {
    const fieldSpec = INPUT_REQUEST_ENTRY_FIELD_SPECS[fieldName];
    const submittedValue = submittedValues.get(fieldName) ?? "";
    if (submittedValue.trim() === "") {
      if (!fieldSpec.isOptional) {
        failedFields.push({ name: fieldName, outcome: SecretEntryFieldOutcome.Failed, error: SECRET_ENTRY_EMPTY_VALUE_ERROR });
      }
      canonicalValues[fieldName] = submittedValue;
      continue;
    }
    const formatCheck = checkFieldFormat(fieldSpec.format, submittedValue, formatContext);
    if (!formatCheck.isValid) {
      failedFields.push({ name: fieldName, outcome: SecretEntryFieldOutcome.Failed, error: formatCheck.errorMessage });
      continue;
    }
    canonicalValues[fieldName] = formatCheck.canonicalValue;
  }
  return { failedFields: failedFields, canonicalValues: failedFields.length > 0 ? {} : canonicalValues };
}
