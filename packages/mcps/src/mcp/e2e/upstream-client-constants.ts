import { SIGN_IN_AGAIN_NEXT_STEP } from "../../shared/recovery-tool-name-constants.js";
import type { IAllowedUpstreamRoute } from "./types.js";

/** Unauthenticated prompt-service route serving plans, token price and token packages. */
export const PRODUCT_CATALOG_PATH = "/v1/public/product-catalog";

/** Exact prompt-service paths that answer without credentials, so a signed-out caller may reach them. */
export const PUBLIC_UPSTREAM_PATHS = [PRODUCT_CATALOG_PATH];

/**
 * Prompt-service routes an agent may reach although no allowed prefix covers them, each for its own methods: the
 * caller's own wallet balance but not its debit route, and an organization wallet's balance, purchase and settings
 * but not the other organization admin routes, and a stored file's bytes through the storage proxy. The backend still
 * checks the caller's organization role and project access.
 */
export const ALLOWED_UPSTREAM_ROUTE_PATTERNS: readonly IAllowedUpstreamRoute[] = [
  { methods: ["GET"], pathPattern: /^\/v1\/protected\/users\/[^/]+\/wallet\/balance$/ },
  { methods: ["GET"], pathPattern: /^\/v1\/protected\/organizations\/[0-9a-fA-F-]+\/wallet\/balance$/ },
  { methods: ["POST"], pathPattern: /^\/v1\/protected\/organizations\/[0-9a-fA-F-]+\/wallet\/topup$/ },
  { methods: ["GET", "PATCH"], pathPattern: /^\/v1\/protected\/organizations\/[0-9a-fA-F-]+\/wallet\/settings$/ },
  { methods: ["POST"], pathPattern: /^\/v1\/protected\/storage\/proxy$/ },
];

/** Prompt-service route prefix of workflow run records. */
export const WORKFLOW_RUN_PREFIX = "/v1/protected/workflowRun";

/** Prompt-service route returning a stored file's bytes to a caller with access to its project (POST, body `{ resourceUrl }`). */
export const STORAGE_PROXY_PATH = "/v1/protected/storage/proxy";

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
