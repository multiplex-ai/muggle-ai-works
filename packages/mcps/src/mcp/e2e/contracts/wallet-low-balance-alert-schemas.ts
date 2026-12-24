import { z } from "zod";

import { MuggleEntityIdSchema } from "../../contracts/muggle-entity-id-schema.js";

/** Input of muggle-remote-wallet-low-balance-alert-get. */
export const WalletLowBalanceAlertGetInputSchema = z.object({
  organizationId: MuggleEntityIdSchema.optional().describe(
    "Organization (UUID) whose wallet settings to read; omit for the signed-in user's personal wallet. List memberships with muggle-remote-organization-list.",
  ),
});

/** Input of muggle-remote-wallet-low-balance-alert-update; a personal update needs isEnabled or thresholdUsd, an organization update needs thresholdUsd. */
export const WalletLowBalanceAlertUpdateInputSchema = z
  .object({
    isEnabled: z
      .boolean()
      .optional()
      .describe("Personal wallet only: switch the low-balance alert on or off. Omit to keep the current setting."),
    thresholdUsd: z
      .number()
      .positive()
      .nullable()
      .optional()
      .describe(
        "Alert threshold in US dollars (e.g. 10 for $10.00): the alert opens when the balance drops below it. null resets it to the default. Omit to keep the current threshold. The personal threshold is at most 10,000.",
      ),
    organizationId: MuggleEntityIdSchema.optional().describe(
      "Organization (UUID) whose threshold to change; only its Owners may. Omit for the signed-in user's personal wallet.",
    ),
  })
  .refine((alertUpdate) => alertUpdate.organizationId === undefined || alertUpdate.isEnabled === undefined, {
    path: ["isEnabled"],
    message:
      "isEnabled applies only to the personal low-balance alert: an organization's alert cannot be switched off. Pass thresholdUsd to change the organization's threshold.",
  })
  .refine(
    (alertUpdate) =>
      alertUpdate.thresholdUsd !== undefined || (alertUpdate.organizationId === undefined && alertUpdate.isEnabled !== undefined),
    { message: "Pass thresholdUsd, or isEnabled for the personal alert" },
  );
