/**
 * The secret entry page's field formats: each rule's shaping, checks and canonical value; the page's embedded copy of the
 * rules agreeing with Works' copy; and the page itself — per-format input attributes, the privacy cue per page, motion
 * only under no-preference, an icon on every button, and nothing loaded from outside the page.
 */
import { describe, expect, it } from "vitest";

import {
  buildFieldFormatContext,
  checkFieldFormat,
  renderFieldFormatScript,
  resolveCardSecurityCodeLength,
} from "../mcp/local/services/secret-entry/field-format/check-field-format.js";
import { SECRET_ENTRY_PRIVACY_CUE_LINES } from "../mcp/local/services/secret-entry/field-format/field-format-constants.js";
import type {
  FieldFormatRule,
  IFieldFormatCheck,
  IFieldFormatContext,
  IFieldFormatRuleTable,
} from "../mcp/local/services/secret-entry/field-format/field-format-types.js";
import { buildSecretEntryCsp, renderSecretEntryHtml } from "../mcp/local/services/secret-entry/render-secret-entry-html.js";
import {
  SecretEntryDestination,
  SecretEntryFieldFormat,
  SecretEntryFieldSource,
  SecretEntryPrivacyCue,
  type ISecretEntryPageField,
  type ISecretEntryPageModel,
} from "../mcp/local/services/secret-entry/secret-entry-types.js";

const DECEMBER_2026 = buildFieldFormatContext(new Date(2026, 11, 14));
const CSP_NONCE = "test-nonce";

interface IFormatCase {
  format: SecretEntryFieldFormat;
  typedValue: string;
  context?: IFieldFormatContext;
  expected: Partial<IFieldFormatCheck>;
}

const FORMAT_CASES: IFormatCase[] = [
  {
    format: SecretEntryFieldFormat.CardNumber,
    typedValue: "4242424242424242",
    expected: { isValid: true, canonicalValue: "4242424242424242", displayValue: "4242 4242 4242 4242" },
  },
  {
    format: SecretEntryFieldFormat.CardNumber,
    typedValue: "378282246310005",
    expected: { isValid: true, canonicalValue: "378282246310005", displayValue: "3782 822463 10005" },
  },
  { format: SecretEntryFieldFormat.CardNumber, typedValue: "4242 42", expected: { isValid: false, displayValue: "4242 42", errorMessage: "Enter the full card number." } },
  {
    format: SecretEntryFieldFormat.CardNumber,
    typedValue: "4242 4242 4242 4241",
    expected: { isValid: false, errorMessage: "This card number is not valid. Check the digits." },
  },
  { format: SecretEntryFieldFormat.CardNumber, typedValue: "4242abcd", expected: { isValid: false, displayValue: "4242", errorMessage: "Use digits only." } },
  {
    format: SecretEntryFieldFormat.CardNumber,
    typedValue: "37828224631000512",
    expected: { isValid: false, displayValue: "3782 822463 10005", errorMessage: "Enter the full card number." },
  },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "08", expected: { isValid: false, displayValue: "08/", errorMessage: "Enter the expiry as MM/YY." } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "9", expected: { isValid: false, displayValue: "09/" } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "0829", expected: { isValid: true, canonicalValue: "08/29", displayValue: "08/29" } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "8/29", expected: { isValid: true, canonicalValue: "08/29" } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "08/2029", expected: { isValid: true, canonicalValue: "08/29" } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "12/26", expected: { isValid: true, canonicalValue: "12/26" } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "11/26", expected: { isValid: false, errorMessage: "This card has expired." } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "13/29", expected: { isValid: false, errorMessage: "The month must be 01 to 12." } },
  { format: SecretEntryFieldFormat.CardExpiry, typedValue: "00/29", expected: { isValid: false, errorMessage: "The month must be 01 to 12." } },
  {
    format: SecretEntryFieldFormat.CardSecurityCode,
    typedValue: "123",
    context: { ...DECEMBER_2026, securityCodeLength: 3 },
    expected: { isValid: true, canonicalValue: "123" },
  },
  {
    format: SecretEntryFieldFormat.CardSecurityCode,
    typedValue: "1234",
    context: { ...DECEMBER_2026, securityCodeLength: 3 },
    expected: { isValid: false, displayValue: "123", errorMessage: "Enter the 3-digit security code." },
  },
  {
    format: SecretEntryFieldFormat.CardSecurityCode,
    typedValue: "1234",
    context: { ...DECEMBER_2026, securityCodeLength: 4 },
    expected: { isValid: true, canonicalValue: "1234" },
  },
  {
    format: SecretEntryFieldFormat.CardSecurityCode,
    typedValue: "12a",
    context: { ...DECEMBER_2026, securityCodeLength: 3 },
    expected: { isValid: false, displayValue: "12", errorMessage: "Use digits only." },
  },
  { format: SecretEntryFieldFormat.PostalCode, typedValue: "94107", expected: { isValid: true, canonicalValue: "94107" } },
  { format: SecretEntryFieldFormat.PostalCode, typedValue: "SW1A 1AA", expected: { isValid: true, canonicalValue: "SW1A 1AA" } },
  { format: SecretEntryFieldFormat.PostalCode, typedValue: "12", expected: { isValid: false, errorMessage: "Use 3 to 10 letters, digits, spaces or hyphens." } },
  { format: SecretEntryFieldFormat.PostalCode, typedValue: "94107!", expected: { isValid: false, displayValue: "94107" } },
  { format: SecretEntryFieldFormat.SignInIdentifier, typedValue: " stan@muggle-ai.com ", expected: { isValid: true, canonicalValue: "stan@muggle-ai.com" } },
  { format: SecretEntryFieldFormat.SignInIdentifier, typedValue: "stan_m", expected: { isValid: true, canonicalValue: "stan_m" } },
  { format: SecretEntryFieldFormat.SignInIdentifier, typedValue: "stan@muggle", expected: { isValid: false, errorMessage: "Enter a valid email address." } },
  { format: SecretEntryFieldFormat.GenericSecret, typedValue: " tok 123 ", expected: { isValid: true, canonicalValue: " tok 123 " } },
  { format: SecretEntryFieldFormat.Password, typedValue: " pw ", expected: { isValid: true, canonicalValue: " pw " } },
];

function loadPageRules(): { ruleTable: IFieldFormatRuleTable; checks: Record<string, FieldFormatRule> } {
  const loadScript = new Function(`${renderFieldFormatScript()}\nreturn { ruleTable: fieldFormatRuleTable, checks: fieldFormatChecks };`);
  return loadScript() as { ruleTable: IFieldFormatRuleTable; checks: Record<string, FieldFormatRule> };
}

function buildPageField(overrides: Partial<ISecretEntryPageField> & { name: string }): ISecretEntryPageField {
  return {
    description: `${overrides.name} description`,
    isMasked: false,
    source: SecretEntryFieldSource.Typed,
    isReplacingExisting: false,
    ...overrides,
  };
}

function buildPageModel(overrides: Partial<ISecretEntryPageModel>): ISecretEntryPageModel {
  return {
    destination: SecretEntryDestination.Safe,
    targetLabel: "Local safe on this computer",
    purpose: "Add a card",
    timeoutSeconds: 300,
    privacyCue: SecretEntryPrivacyCue.LocalSafe,
    fields: [buildPageField({ name: "apiToken", isMasked: true })],
    ...overrides,
  };
}

describe("field format rules", () => {
  it.each(FORMAT_CASES)("$format: $typedValue", ({ format, typedValue, context, expected }) => {
    expect(checkFieldFormat(format, typedValue, context ?? DECEMBER_2026)).toMatchObject(expected);
  });

  it.each(FORMAT_CASES)("the page's embedded rules agree for $format: $typedValue", ({ format, typedValue, context }) => {
    const pageRules = loadPageRules();
    const pageRule = pageRules.checks[format];
    const serverCheck = checkFieldFormat(format, typedValue, context ?? DECEMBER_2026);
    if (pageRule === undefined) {
      expect(serverCheck).toMatchObject({ isValid: true, canonicalValue: typedValue });
      return;
    }
    expect(pageRule(typedValue, pageRules.ruleTable, context ?? DECEMBER_2026)).toEqual(serverCheck);
  });

  it("reads a saved card's security code length from its hint's brand", () => {
    expect(resolveCardSecurityCodeLength("Amex ••• 0005")).toBe(4);
    expect(resolveCardSecurityCodeLength("Visa ••• 4242")).toBe(3);
    expect(resolveCardSecurityCodeLength("Card ••• 1234")).toBe(3);
    expect(resolveCardSecurityCodeLength(undefined)).toBe(3);
  });
});

describe("the secret entry page", () => {
  const cardFields = [
    buildPageField({ name: "number", format: SecretEntryFieldFormat.CardNumber }),
    buildPageField({ name: "expiry", format: SecretEntryFieldFormat.CardExpiry }),
    buildPageField({ name: "cardholderName", format: SecretEntryFieldFormat.CardholderName }),
    buildPageField({ name: "billingPostalCode", format: SecretEntryFieldFormat.PostalCode }),
  ];

  it.each([
    { field: cardFields[0], attributes: ['type="text"', 'inputmode="numeric"', 'autocomplete="cc-number"', 'maxlength="23"'] },
    { field: cardFields[1], attributes: ['type="text"', 'inputmode="numeric"', 'autocomplete="cc-exp"'] },
    { field: cardFields[2], attributes: ['type="text"', 'autocomplete="cc-name"'] },
    { field: cardFields[3], attributes: ['type="text"', 'autocomplete="postal-code"', 'maxlength="10"'] },
    {
      field: buildPageField({ name: "securityCode", isMasked: true, format: SecretEntryFieldFormat.CardSecurityCode, securityCodeLength: 4 }),
      attributes: ['type="password"', 'inputmode="numeric"', 'autocomplete="cc-csc"', 'data-security-code-length="4"'],
    },
    {
      field: buildPageField({ name: "identifier", format: SecretEntryFieldFormat.SignInIdentifier }),
      attributes: ['type="text"', 'inputmode="email"', 'autocomplete="username"'],
    },
    {
      field: buildPageField({ name: "password", isMasked: true, format: SecretEntryFieldFormat.Password }),
      attributes: ['type="password"', 'autocomplete="current-password"'],
    },
    {
      field: buildPageField({ name: "authenticatorSecret", isMasked: true, format: SecretEntryFieldFormat.AuthenticatorSecret }),
      attributes: ['type="password"', 'autocomplete="off"'],
    },
    { field: buildPageField({ name: "apiToken", isMasked: true }), attributes: ['type="password"', 'autocomplete="off"', 'data-format="generic-secret"'] },
  ])("gives the $field.name field its type, keyboard and autofill token", ({ field, attributes }) => {
    const pageHtml = renderSecretEntryHtml(buildPageModel({ fields: [field] }), CSP_NONCE);
    const inputTag = pageHtml.match(new RegExp(`<input [^>]*name="${field.name}"[^>]*>`))?.[0] ?? "";
    for (const attribute of attributes) {
      expect(inputTag).toContain(attribute);
    }
  });

  it.each([SecretEntryPrivacyCue.LocalSafe, SecretEntryPrivacyCue.PaymentOnly, SecretEntryPrivacyCue.ProjectCloud])(
    "names where the values go for the %s cue, and no other cue",
    (privacyCue) => {
      const pageHtml = renderSecretEntryHtml(buildPageModel({ privacyCue: privacyCue }), CSP_NONCE);
      for (const [cue, cueLine] of Object.entries(SECRET_ENTRY_PRIVACY_CUE_LINES)) {
        expect(pageHtml.includes(cueLine)).toBe(cue === privacyCue);
      }
      expect(pageHtml).toContain('class="lock-shackle"');
    },
  );

  it("animates the cue only when the system allows motion", () => {
    const pageHtml = renderSecretEntryHtml(buildPageModel({}), CSP_NONCE);
    const noPreferenceBlock = pageHtml.slice(pageHtml.indexOf("@media (prefers-reduced-motion: no-preference)"));
    expect(noPreferenceBlock).toContain("@keyframes cue-ring");
    const outsideMotionBlock = pageHtml.slice(0, pageHtml.indexOf("@media (prefers-reduced-motion: no-preference)"));
    expect(outsideMotionBlock).not.toMatch(/animation|transition:transform/);
    expect(pageHtml).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("centers one contained panel with margin to the window edge", () => {
    const pageHtml = renderSecretEntryHtml(buildPageModel({}), CSP_NONCE);
    expect(pageHtml).toMatch(/body \{[^}]*min-height:100dvh;[^}]*display:flex;[^}]*padding:24px 16px;/);
    expect(pageHtml).toMatch(/\.panel \{ margin:auto;[^}]*border:1px solid var\(--line\);[^}]*border-radius:16px;/);
    expect(pageHtml).toContain('<main class="panel">');
  });

  it("puts an icon beside the text of every button", () => {
    const pageHtml = renderSecretEntryHtml(
      buildPageModel({ fields: cardFields, savedEntries: [{ name: "payment_card_shop_test", hint: "Visa ••• 4242" }] }),
      CSP_NONCE,
    );
    const buttonTags = pageHtml.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? [];
    expect(buttonTags).toHaveLength(3);
    for (const buttonTag of buttonTags) {
      expect(buttonTag).toMatch(/<svg class="icon"[\s\S]*<\/svg><span>[^<]+<\/span><\/button>$/);
    }
  });

  it("checks an edited field and seals the cue without relying on blur", () => {
    const pageHtml = renderSecretEntryHtml(buildPageModel({ fields: cardFields }), CSP_NONCE);
    expect(pageHtml).toContain('input.addEventListener("change", function () { markLeft(box); });');
    expect(pageHtml).toMatch(/input\.addEventListener\("keydown", function \(event\) \{\s*if \(event\.key === "Tab"\) \{ markLeft\(box\); \}/);
    expect(pageHtml).toMatch(/activeBox\.dataset\.entered = "true";\s*sealCue\(target\);/);
    expect(pageHtml).toContain('document.addEventListener("focusin", function (event) { enterField(event.target); });');
    expect(pageHtml).toContain('document.addEventListener("click", function (event) { enterField(event.target); });');
    expect(pageHtml).toMatch(/input\.addEventListener\("input", function \(event\) \{[\s\S]*?sealCue\(input\);[\s\S]*?\}\);/);
    expect(pageHtml).not.toContain('form.addEventListener("focusin"');
  });

  it("starts with submit disabled and keeps everything inline under the response's nonce", () => {
    const pageHtml = renderSecretEntryHtml(buildPageModel({ fields: cardFields }), CSP_NONCE);
    expect(pageHtml).toMatch(/<button type="submit" class="primary" id="submit-button" disabled>/);
    expect(pageHtml).not.toMatch(/\s(src|href)=/);
    expect(pageHtml.match(/<(style|script)[^>]*>/g)).toEqual([`<style nonce="${CSP_NONCE}">`, `<script nonce="${CSP_NONCE}">`]);
    expect(buildSecretEntryCsp(CSP_NONCE)).toContain("default-src 'none'");
  });
});
