/**
 * Prompt-service routes of the wallet balances and the organization token purchase, and the personal balance read.
 */

import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import { buildDashboardUrl, DashboardPage, withDashboardUrl } from "../../../shared/dashboard-link/index.js";
import { resolveLocalRunIdentityAsync } from "../../../shared/local-run-identity.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import {
  ORGANIZATION_WALLET_TOP_UP_SEGMENT,
  ORGANIZATIONS_PREFIX,
  USERS_PREFIX,
  WALLET_BALANCE_SEGMENT,
} from "./upstream-route-constants.js";

/**
 * Build the route of one user's personal wallet balance.
 * @param userId - Account id the backend knows the user by.
 * @returns The prompt-service path.
 */
export function buildPersonalWalletBalancePath(userId: string): string {
  return `${USERS_PREFIX}/${encodeURIComponent(userId)}/${WALLET_BALANCE_SEGMENT}`;
}

/**
 * Build the route of an organization wallet's balance, beside `buildOrganizationWalletSettingsPath`.
 * @param organizationId - Organization whose balance to read.
 * @returns The path, e.g. `/v1/protected/organizations/<id>/wallet/balance`.
 */
export function buildOrganizationWalletBalancePath(organizationId: string): string {
  return `${ORGANIZATIONS_PREFIX}/${organizationId}/${WALLET_BALANCE_SEGMENT}`;
}

/**
 * Build the route of an organization token purchase checkout.
 * @param organizationId - Organization the tokens are bought for.
 * @returns The path, e.g. `/v1/protected/organizations/<id>/wallet/topup`.
 */
export function buildOrganizationWalletTopUpPath(organizationId: string): string {
  return `${ORGANIZATIONS_PREFIX}/${organizationId}/${ORGANIZATION_WALLET_TOP_UP_SEGMENT}`;
}

/**
 * Read the signed-in user's personal wallet balance. The backend serves a balance only to its own user,
 * so the account id comes from the credential in effect rather than from the agent.
 *
 * Output shape: `{ balance: 4200000, dashboardUrl: "https://www.muggle-ai.com/muggleTestV0/dashboard/billing" }`
 * @param correlationId - Correlation id of the tool call.
 * @returns The backend's balance with the personal billing page attached.
 * @throws When no credential is in effect or the backend refuses the read.
 */
export async function readPersonalWalletBalanceAsync(correlationId: string): Promise<unknown> {
  const identity = await resolveLocalRunIdentityAsync();
  const credentials = await getCallerCredentialsAsync();
  const upstreamResponse = await getPromptServiceClient().execute(
    { method: "GET", path: buildPersonalWalletBalancePath(identity.userId) },
    credentials,
    correlationId,
  );
  return withDashboardUrl(upstreamResponse.data, buildDashboardUrl({ page: DashboardPage.Billing }));
}
