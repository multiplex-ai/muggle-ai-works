import { SecretEntryKindEnum } from "../studio-user-handover-types.js";
import { CARD_BRAND_PREFIXES, SECRET_ENTRY_HINT_MASK, UNKNOWN_CARD_BRAND } from "./run-answer-constants.js";

/**
 * Name a new safe entry for its kind and site, unique among the safe's names.
 *
 * @param params.kind - Account or payment card.
 * @param params.site - The site it belongs to.
 * @param params.existingNames - The safe's entry names.
 * @returns e.g. `account_mcpservers_org`, or `account_mcpservers_org_2` when that is taken.
 */
export function buildSecretEntryName(params: {
  kind: SecretEntryKindEnum;
  site: string;
  existingNames: ReadonlySet<string>;
}): string {
  const siteSlug = params.site.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "site";
  const baseName = `${params.kind}_${siteSlug}`;
  if (!params.existingNames.has(baseName)) return baseName;
  let suffix = 2;
  while (params.existingNames.has(`${baseName}_${suffix}`)) suffix += 1;
  return `${baseName}_${suffix}`;
}

function maskIdentifier(identifier: string): string {
  const trimmedIdentifier = identifier.trim();
  const atIndex = trimmedIdentifier.indexOf("@");
  if (atIndex > 0) return `${trimmedIdentifier[0]}${SECRET_ENTRY_HINT_MASK}${trimmedIdentifier.slice(atIndex)}`;
  if (trimmedIdentifier.length <= 4) return `${trimmedIdentifier[0] ?? ""}${SECRET_ENTRY_HINT_MASK}`;
  return `${trimmedIdentifier.slice(0, 2)}${SECRET_ENTRY_HINT_MASK}${trimmedIdentifier.slice(-2)}`;
}

function describeCard(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, "");
  const brand = CARD_BRAND_PREFIXES.find((cardBrand) => cardBrand.pattern.test(digits))?.brand ?? UNKNOWN_CARD_BRAND;
  return `${brand} ${SECRET_ENTRY_HINT_MASK} ${digits.slice(-4)}`;
}

/**
 * The hint a person recognises an entry by without its value showing.
 *
 * @param params.kind - Account or payment card.
 * @param params.fieldValues - The entry's values by field name.
 * @returns An account's identifier with its middle masked (`s•••@muggle-ai.com`), or a card's brand and last four
 * (`Visa ••• 4242`).
 */
export function buildSecretEntryHint(params: { kind: SecretEntryKindEnum; fieldValues: Record<string, string> }): string {
  return params.kind === SecretEntryKindEnum.Account
    ? maskIdentifier(params.fieldValues.identifier ?? "")
    : describeCard(params.fieldValues.number ?? "");
}
