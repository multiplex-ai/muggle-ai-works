/**
 * Login/logout/status commands for authentication.
 */

import {
  ApiKeyVerdict,
  assertDeviceCodeClientProvisioned,
  CredentialSource,
  getActiveRuntimeTarget,
  getConfig,
  getLogger,
  hasApiKey,
  isApiKeyCredentialSource,
  MUGGLE_API_KEY_ENV_VAR,
  performApiKeyLogin,
  performLogin,
  performLogout,
  resolveApiKey,
  resolveEffectiveAuthStatusAsync,
} from "../../packages/mcps/src/index.js";

const logger = getLogger();

/**
 * Options for the login command.
 */
export interface ILoginOptions {
  /** Name for the API key. */
  keyName?: string;
  /** API key expiry: 30d, 90d, 1y, never. */
  keyExpiry?: string;
  /** Existing API key to sign in with, skipping the device-code flow. */
  apiKey?: string;
  /** Read the existing API key from standard input. */
  apiKeyStdin?: boolean;
}

/**
 * Read an API key piped on standard input.
 * @returns The trimmed key, empty when nothing was piped.
 */
async function readApiKeyFromStdinAsync(): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  return Buffer.concat(chunks).toString("utf-8").trim();
}

/**
 * Sign in with an existing API key: verify it with Muggle AI, then store it.
 * @param apiKey - The key to verify and store.
 */
async function loginWithApiKeyAsync (apiKey: string): Promise<void> {
  console.log("Verifying API key...");

  const loginResult = await performApiKeyLogin(apiKey);

  if (loginResult.verdict === ApiKeyVerdict.Accepted) {
    console.log("✓ API key verified and stored.");
    console.log(`  Saved to: ${loginResult.apiKeyFilePath}`);
    console.log("\nYou can now use Muggle Works tools without a browser sign-in.");
    console.log("Local browser runs still need 'muggle login'; cloud workflows work with the key alone.");
    return;
  }

  if (loginResult.verdict === ApiKeyVerdict.Rejected) {
    console.error("✗ API key rejected: it is invalid, revoked or expired. Nothing was stored.");
  } else {
    console.error(`✗ Could not reach Muggle AI at ${getConfig().e2e.promptServiceBaseUrl} to verify the key. Nothing was stored.`);
  }

  process.exit(1);
}

/**
 * Execute the login command.
 * @param options - Command options.
 */
export async function loginCommand (options: ILoginOptions): Promise<void> {
  console.log("\nMuggle AI Login");
  console.log("===============\n");

  if (options.apiKey !== undefined || options.apiKeyStdin) {
    const apiKey = options.apiKeyStdin ? await readApiKeyFromStdinAsync() : options.apiKey?.trim() ?? "";

    if (!apiKey) {
      console.error("✗ No API key given. Pass --api-key <key>, or pipe it to --api-key-stdin.");
      process.exit(1);
      return;
    }

    await loginWithApiKeyAsync(apiKey);
    return;
  }

  // Fail before contacting Auth0: an unprovisioned client comes back as an
  // opaque 403 that says nothing about which target is misconfigured.
  assertDeviceCodeClientProvisioned(getActiveRuntimeTarget());

  const expiry = (options.keyExpiry || "90d") as "30d" | "90d" | "1y" | "never";

  console.log("Starting device code authentication...");
  console.log("A browser window will open for you to complete login.\n");

  const loginResult = await performLogin(options.keyName, expiry);

  if (loginResult.success) {
    console.log("✓ Login successful!");

    if (loginResult.credentials?.email) {
      console.log(`  Logged in as: ${loginResult.credentials.email}`);
    }

    if (loginResult.credentials?.apiKey) {
      console.log("  API key created and stored for future use.");
    }

    console.log("\nYou can now use Muggle Works tools.");
  } else {
    console.error("✗ Login failed");

    if (loginResult.error) {
      console.error(`  Error: ${loginResult.error}`);
    }

    if (loginResult.deviceCodeResponse) {
      console.log("\nIf browser didn't open, visit:");
      console.log(`  ${loginResult.deviceCodeResponse.verificationUriComplete}`);
      console.log(`  Code: ${loginResult.deviceCodeResponse.userCode}`);
    }

    process.exit(1);
  }
}

/**
 * Execute the logout command.
 */
export async function logoutCommand (): Promise<void> {
  console.log("\nLogging out...");

  performLogout();

  console.log("✓ Credentials cleared successfully.");

  // The environment variable outlives the stored files, so the next call would still be signed.
  if (resolveApiKey()?.source === CredentialSource.ApiKeyEnv) {
    console.log(`  ${MUGGLE_API_KEY_ENV_VAR} is still set in this environment; unset it to stop signing requests with it.`);
  }

  logger.info("Logout completed");
}

/**
 * Execute the status command.
 */
export async function statusCommand (): Promise<void> {
  console.log("\nAuthentication Status");
  console.log("=====================\n");

  console.log(`Runtime target: ${getActiveRuntimeTarget()}`);
  console.log(`Backend: ${getConfig().e2e.promptServiceBaseUrl}\n`);

  const status = await resolveEffectiveAuthStatusAsync();
  const hasStoredApiKey = hasApiKey();

  if (status.authenticated) {
    console.log("✓ Authenticated");
    console.log(`  Credential source: ${status.credentialSource}`);

    if (!status.isVerified) {
      console.log("  (API key not verified - Muggle AI was unreachable)");
    }

    if (status.email) {
      console.log(`  Email: ${status.email}`);
    }

    if (status.userId) {
      console.log(`  User ID: ${status.userId}`);
    }

    if (status.expiresAt) {
      const expiresDate = new Date(status.expiresAt);
      console.log(`  Token expires: ${expiresDate.toLocaleString()}`);

      if (status.isExpired) {
        console.log("  (Token expired - will refresh automatically on next API call)");
      }
    }

    console.log(`  API Key: ${hasStoredApiKey ? "Yes" : "No"}`);

    if (isApiKeyCredentialSource(status.credentialSource) && !status.email) {
      console.log("  Local browser runs need 'muggle login'; cloud workflows work with the key alone.");
    }
  } else if (status.isApiKeyRejected) {
    console.log("✗ Not authenticated");
    console.log(`  The API key from ${status.credentialSource} was rejected: it is invalid, revoked or expired.`);
    console.log(`\nReplace ${MUGGLE_API_KEY_ENV_VAR}, or run 'muggle login --api-key-stdin' with a valid key.`);
  } else {
    console.log("✗ Not authenticated");
    console.log(`\nRun 'muggle login' to authenticate, or set ${MUGGLE_API_KEY_ENV_VAR} for headless use.`);
  }
}
