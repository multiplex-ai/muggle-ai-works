/** How an organization's low-balance level is set; the string values are the prompt-service wire format. */
export enum LowBalanceLevelModeEnum {
  /** A share of the organization wallet's most recent credit. */
  Default = "DEFAULT",
  /** A level an Owner sets. */
  Fixed = "FIXED",
}

/** Body of `GET` and `PUT /v1/protected/wallet/low-balance-alert`: the personal alert with its threshold resolved. */
export interface ILowBalanceAlertSettingsView {
  isEnabled: boolean;
  /** Effective threshold in dollars, two decimals. */
  thresholdUsd: number;
  thresholdTokens: number;
  /** True when no custom threshold is saved. */
  isDefault: boolean;
  defaultThresholdUsd: number;
}

/** Body of `PUT /v1/protected/wallet/low-balance-alert`; a null threshold resets it to the default. */
export interface ILowBalanceAlertSettingsUpdateBody {
  isEnabled: boolean;
  thresholdUsd: number | null;
}

/** The fields of `GET /v1/protected/organizations/:orgId/wallet/settings` a threshold update carries back. */
export interface IOrganizationWalletSettingsView {
  lowBalanceLevelMode: LowBalanceLevelModeEnum;
  fixedLevelUsd: number | null;
  resolvedLevelUsd: number;
  isLowBalanceEmailEnabled: boolean;
  autoTopUp: {
    isEnabled: boolean;
    amountUsd: number | null;
  };
}

/** Body of `PATCH /v1/protected/organizations/:orgId/wallet/settings`: the organization's full settings. */
export interface IOrganizationWalletSettingsUpdateBody {
  lowBalanceLevelMode: LowBalanceLevelModeEnum;
  /** A FIXED level in dollars; a FIXED body carries this or `fixedLevelTokens`, never both. */
  fixedLevelUsd?: number;
  /** A FIXED level in tokens, as the settings read returns it. */
  fixedLevelTokens?: number;
  isLowBalanceEmailEnabled: boolean;
  autoTopUp: {
    isEnabled: boolean;
    amountUsd?: number;
  };
}
