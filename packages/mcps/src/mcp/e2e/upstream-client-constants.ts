/** Unauthenticated prompt-service route serving plans, token price and token packages. */
export const PRODUCT_CATALOG_PATH = "/v1/public/product-catalog";

/** Exact prompt-service paths that answer without credentials, so a signed-out caller may reach them. */
export const PUBLIC_UPSTREAM_PATHS = [PRODUCT_CATALOG_PATH];

/** Prompt-service route prefix of workflow run records. */
export const WORKFLOW_RUN_PREFIX = "/v1/protected/workflowRun";

/** Prompt-service route creating the cloud run record of a local run (POST). */
export const LOCAL_WORKFLOW_RUN_PATH = `${WORKFLOW_RUN_PREFIX}/local`;
