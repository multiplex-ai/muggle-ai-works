import { z } from "zod";

import { MuggleEntityIdSchema } from "../../contracts/muggle-entity-id-schema.js";
import { LowBalanceLevelModeEnum } from "../../tools/e2e/wallet-low-balance-alert-types.js";

const OrganizationWalletIdSchema = MuggleEntityIdSchema.describe(
  "Organization (UUID) whose wallet to reach, from muggle-remote-organization-list",
);
const OrganizationTokenAmountUsdSchema = z
  .number()
  .int()
  .positive()
  .describe("Whole US dollars; the limits are purchase.minAmountUsd and purchase.maxAmountUsd from muggle-remote-organization-wallet-settings-get");

/** Input of the organization wallet reads: balance and settings. */
export const OrganizationWalletTargetInputSchema = z.object({
  organizationId: OrganizationWalletIdSchema,
});

/** Input of muggle-remote-organization-wallet-topup. */
export const OrganizationWalletTopUpInputSchema = z.object({
  organizationId: OrganizationWalletIdSchema,
  amountUsd: OrganizationTokenAmountUsdSchema,
  checkoutSuccessCallback: z.string().url().describe("URL to return to when checkout succeeds"),
  checkoutCancelCallback: z.string().url().describe("URL to return to when checkout is canceled"),
});

/** Input of muggle-remote-organization-wallet-settings-update: the full settings the Owner wants. */
export const OrganizationWalletSettingsUpdateInputSchema = z.object({
  organizationId: OrganizationWalletIdSchema,
  lowBalanceLevelMode: z
    .nativeEnum(LowBalanceLevelModeEnum)
    .describe("As muggle-remote-organization-wallet-settings-get returns it. DEFAULT: a share of the most recent credit; FIXED: fixedLevelTokens. Auto top-up fires below this level; change it with muggle-remote-wallet-low-balance-alert-update"),
  fixedLevelTokens: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Low-balance level in tokens as muggle-remote-organization-wallet-settings-get returns it; required when lowBalanceLevelMode is FIXED, left out when null"),
  isLowBalanceEmailEnabled: z.boolean().describe("Whether Owners and Admins are emailed when the balance falls below the level"),
  autoTopUp: z
    .object({
      isEnabled: z.boolean().describe("Whether auto top-up charges the saved card"),
      amountUsd: OrganizationTokenAmountUsdSchema.optional().describe("Amount each auto top-up charges; required when isEnabled"),
    })
    .describe("Auto top-up; the card is the one saved by the organization's last card purchase"),
});
