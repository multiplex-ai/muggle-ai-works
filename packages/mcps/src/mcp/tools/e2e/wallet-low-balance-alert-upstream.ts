import type { z } from "zod";

import { getCallerCredentialsAsync } from "../../../shared/auth.js";
import type { WalletLowBalanceAlertUpdateInputSchema } from "../../e2e/contracts/index.js";
import type { ICallerCredentials, IUpstreamCall } from "../../e2e/types.js";
import { getPromptServiceClient } from "../../e2e/upstream-client.js";
import {
  ORGANIZATION_WALLET_SETTINGS_SEGMENT,
  ORGANIZATIONS_PREFIX,
  PERSONAL_LOW_BALANCE_ALERT_PATH,
} from "./upstream-route-constants.js";
import {
  type ILowBalanceAlertSettingsUpdateBody,
  type ILowBalanceAlertSettingsView,
  type IOrganizationWalletSettingsUpdateBody,
  type IOrganizationWalletSettingsView,
  LowBalanceLevelModeEnum,
} from "./wallet-low-balance-alert-types.js";

type LowBalanceAlertUpdateInput = z.infer<typeof WalletLowBalanceAlertUpdateInputSchema>;

/**
 * Prompt-service path of an organization's wallet settings.
 * @param organizationId - Organization whose settings to address.
 * @returns The path, e.g. `/v1/protected/organizations/<id>/wallet/settings`.
 */
export function buildOrganizationWalletSettingsPath(organizationId: string): string {
  return `${ORGANIZATIONS_PREFIX}/${organizationId}/${ORGANIZATION_WALLET_SETTINGS_SEGMENT}`;
}

/**
 * The read of the low-balance alert: the personal setting, or the organization's wallet settings when given an id.
 * @param organizationId - Organization to read; undefined for the caller's personal wallet.
 * @returns The upstream GET.
 */
export function buildLowBalanceAlertGetCall(organizationId: string | undefined): IUpstreamCall {
  return {
    method: "GET",
    path: organizationId === undefined ? PERSONAL_LOW_BALANCE_ALERT_PATH : buildOrganizationWalletSettingsPath(organizationId),
  };
}

/**
 * Whether a personal update leaves a field to the saved setting, so the current one must be read first.
 * @param alertUpdate - The validated tool input.
 * @returns True when isEnabled or thresholdUsd is omitted.
 */
export function isCurrentPersonalAlertNeeded(alertUpdate: LowBalanceAlertUpdateInput): boolean {
  return alertUpdate.isEnabled === undefined || alertUpdate.thresholdUsd === undefined;
}

/**
 * The PUT body of a personal update: each omitted field keeps its saved value.
 * @param alertUpdate - The validated tool input.
 * @param currentAlert - The saved setting; required when {@link isCurrentPersonalAlertNeeded} is true.
 * @returns The full body the backend replaces the setting with.
 */
export function buildPersonalLowBalanceAlertBody(
  alertUpdate: LowBalanceAlertUpdateInput,
  currentAlert: ILowBalanceAlertSettingsView | undefined,
): ILowBalanceAlertSettingsUpdateBody {
  // A default threshold is sent back as null so it keeps following the default rather than freezing today's value.
  const savedThresholdUsd = currentAlert?.isDefault === false ? currentAlert.thresholdUsd : null;
  return {
    isEnabled: alertUpdate.isEnabled ?? currentAlert?.isEnabled ?? true,
    thresholdUsd: alertUpdate.thresholdUsd === undefined ? savedThresholdUsd : alertUpdate.thresholdUsd,
  };
}

/**
 * The PATCH body of an organization threshold update: the current settings with only the low-balance level changed.
 * @param currentSettings - The organization's settings as read just before.
 * @param thresholdUsd - New level in dollars; null returns the organization to its default level.
 * @returns The full settings body the backend replaces them with.
 */
export function buildOrganizationWalletSettingsBody(
  currentSettings: IOrganizationWalletSettingsView,
  thresholdUsd: number | null,
): IOrganizationWalletSettingsUpdateBody {
  const autoTopUpAmountUsd = currentSettings.autoTopUp.amountUsd;
  return {
    lowBalanceLevelMode: thresholdUsd === null ? LowBalanceLevelModeEnum.Default : LowBalanceLevelModeEnum.Fixed,
    ...(thresholdUsd !== null && { fixedLevelUsd: thresholdUsd }),
    isLowBalanceEmailEnabled: currentSettings.isLowBalanceEmailEnabled,
    autoTopUp: {
      isEnabled: currentSettings.autoTopUp.isEnabled,
      ...(autoTopUpAmountUsd !== null && { amountUsd: autoTopUpAmountUsd }),
    },
  };
}

async function executeUpstreamAsync<TResponse>(
  upstreamCall: IUpstreamCall,
  credentials: ICallerCredentials,
  correlationId: string,
): Promise<TResponse> {
  const upstreamResponse = await getPromptServiceClient().execute<TResponse>(upstreamCall, credentials, correlationId);
  return upstreamResponse.data;
}

/**
 * Update the personal or an organization's low-balance alert, reading the current settings first where the write replaces them whole.
 * @param params.alertUpdate - The validated tool input.
 * @param params.correlationId - Request correlation ID.
 * @returns The backend's view after the save: the personal alert view, or the organization's wallet settings.
 */
export async function updateLowBalanceAlertAsync(params: {
  alertUpdate: LowBalanceAlertUpdateInput;
  correlationId: string;
}): Promise<unknown> {
  const { alertUpdate, correlationId } = params;
  const credentials = await getCallerCredentialsAsync();
  if (alertUpdate.organizationId !== undefined) {
    const currentSettings = await executeUpstreamAsync<IOrganizationWalletSettingsView>(
      buildLowBalanceAlertGetCall(alertUpdate.organizationId),
      credentials,
      correlationId,
    );
    return executeUpstreamAsync(
      {
        method: "PATCH",
        path: buildOrganizationWalletSettingsPath(alertUpdate.organizationId),
        body: buildOrganizationWalletSettingsBody(currentSettings, alertUpdate.thresholdUsd ?? null),
      },
      credentials,
      correlationId,
    );
  }
  const currentAlert = isCurrentPersonalAlertNeeded(alertUpdate)
    ? await executeUpstreamAsync<ILowBalanceAlertSettingsView>(buildLowBalanceAlertGetCall(undefined), credentials, correlationId)
    : undefined;
  return executeUpstreamAsync(
    {
      method: "PUT",
      path: PERSONAL_LOW_BALANCE_ALERT_PATH,
      body: buildPersonalLowBalanceAlertBody(alertUpdate, currentAlert),
    },
    credentials,
    correlationId,
  );
}
