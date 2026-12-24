import { SIGN_IN_AGAIN_NEXT_STEP } from "../../shared/recovery-tool-name-constants.js";

/** Unauthenticated prompt-service route serving plans, token price and token packages. */
export const PRODUCT_CATALOG_PATH = "/v1/public/product-catalog";

/** Exact prompt-service paths that answer without credentials, so a signed-out caller may reach them. */
export const PUBLIC_UPSTREAM_PATHS = [PRODUCT_CATALOG_PATH];

/** Organization routes an agent may reach beyond the membership read: an organization's wallet settings, whose writes the backend keeps Owner-only. */
export const ALLOWED_ORGANIZATION_UPSTREAM_PATH_PATTERNS = [/^\/v1\/protected\/organizations\/[0-9a-fA-F-]+\/wallet\/settings$/];

/** Prompt-service route prefix of workflow run records. */
export const WORKFLOW_RUN_PREFIX = "/v1/protected/workflowRun";

/** Prompt-service route creating the cloud run record of a local run (POST). */
export const LOCAL_WORKFLOW_RUN_PATH = `${WORKFLOW_RUN_PREFIX}/local`;

/** Status prompt-service answers when the paying wallet cannot cover the request. */
export const INSUFFICIENT_BALANCE_STATUS = 402;

/** Error-body `code` prompt-service sends when the caller's session has expired. */
export const SESSION_EXPIRED_BODY_CODE = "SESSION_EXPIRED";

/** What a rejected session reads as when the backend names no other reason. */
export const SESSION_EXPIRED_MESSAGE = `Your sign-in expired. ${SIGN_IN_AGAIN_NEXT_STEP}`;

/** Error-body field holding the prose; every other field is a fact kept for the caller. */
export const ERROR_BODY_MESSAGE_FIELD = "message";
