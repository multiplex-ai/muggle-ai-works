import { buildDashboardUrl, DashboardPage } from "../../../shared/dashboard-link/index.js";
import { SIGN_IN_AGAIN_NEXT_STEP } from "../../../shared/recovery-tool-name-constants.js";
import { OWNER_TOP_UP_NEXT_STEP } from "../../../shared/wallet-owner-request-constants.js";
import { GatewayError, McpErrorCode } from "../../e2e/types.js";
import { readUpstreamErrorBodyCode } from "../../e2e/upstream-error-body.js";
import {
  ASK_OWNER_TO_TOP_UP_NEXT_STEP,
  PROJECT_TOKEN_CAP_REACHED_BODY_CODE,
  RAISE_PROJECT_CAP_NEXT_STEP,
} from "./gateway-error-output-constants.js";
import { PayingWalletKind, type IGatewayErrorToolOutput } from "./gateway-error-output-types.js";

function appendSentence(leadingText: string, nextSentence: string): string {
  const separator = /[.!?]$/.test(leadingText.trimEnd()) ? " " : ". ";
  return `${leadingText.trimEnd()}${separator}${nextSentence}`;
}

function resolveNextStep(gatewayError: GatewayError, reasonCode: string | undefined): string | undefined {
  if (gatewayError.code === McpErrorCode.UNAUTHORIZED) {
    return SIGN_IN_AGAIN_NEXT_STEP;
  }
  if (gatewayError.code === McpErrorCode.INSUFFICIENT_BALANCE) {
    return gatewayError.details?.canViewerPurchase === false ? ASK_OWNER_TO_TOP_UP_NEXT_STEP : OWNER_TOP_UP_NEXT_STEP;
  }
  if (reasonCode === PROJECT_TOKEN_CAP_REACHED_BODY_CODE) {
    return RAISE_PROJECT_CAP_NEXT_STEP;
  }
  return undefined;
}

function resolveBillingUrl(gatewayError: GatewayError): string | undefined {
  if (gatewayError.code !== McpErrorCode.INSUFFICIENT_BALANCE) {
    return undefined;
  }
  const organizationId = gatewayError.details?.organizationId;
  const isOrganizationWallet = gatewayError.details?.payingWalletKind === PayingWalletKind.Organization;
  // Without the paying organization's id the organization page cannot open on its wallet.
  if (isOrganizationWallet && typeof organizationId === "string" && organizationId.length > 0) {
    return buildDashboardUrl({ page: DashboardPage.OrganizationBilling, organizationId: organizationId });
  }
  return buildDashboardUrl({ page: DashboardPage.Billing });
}

/**
 * The tool result for a failed remote call: the backend's reason code, its facts, and the next step an agent takes.
 *
 * @param gatewayError - The error the call failed with.
 * @returns The tool output to serialize as the error result.
 *
 * Output shape: `{ error: "INSUFFICIENT_BALANCE", code: "INSUFFICIENT_BALANCE", message: "Out of tokens. The top-up is the owner's step: …", details: { payingWalletKind: "personal", canViewerPurchase: true }, dashboardUrl: "https://www.muggle-ai.com/muggleTestV0/dashboard/billing" }`
 */
export function buildGatewayErrorToolOutput(gatewayError: GatewayError): IGatewayErrorToolOutput {
  const reasonCode = readUpstreamErrorBodyCode(gatewayError.details);
  const nextStep = resolveNextStep(gatewayError, reasonCode);
  const billingUrl = resolveBillingUrl(gatewayError);
  const message =
    nextStep === undefined || gatewayError.message.includes(nextStep)
      ? gatewayError.message
      : appendSentence(gatewayError.message, nextStep);
  return {
    error: gatewayError.code,
    code: reasonCode ?? gatewayError.code,
    message: message,
    ...(gatewayError.details && { details: gatewayError.details }),
    ...(billingUrl && { dashboardUrl: billingUrl }),
  };
}
