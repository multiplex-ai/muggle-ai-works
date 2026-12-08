import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SecretSafeKeyStoreBackend } from "../mcp/local/services/secret-safe/secret-safe-types.js";
import type { ISecretSafeKeyStore } from "../mcp/local/services/secret-safe/secret-safe-types.js";
import { GMAIL_OS_KEYSTORE_DISABLED_VALUE, GMAIL_OS_KEYSTORE_ENV_VAR } from "../shared/gmail/gmail-constants.js";
import { resolveGmailKeyStore, setGmailKeyStore } from "../shared/gmail/gmail-key-store.js";

const stubKeyStore: ISecretSafeKeyStore = {
  backend: SecretSafeKeyStoreBackend.MacKeychain,
  readDataKey: async () => null,
  writeDataKey: async () => undefined,
};

describe("gmail key store selection", () => {
  let originalKeyStoreSwitch: string | undefined;

  beforeEach(() => {
    originalKeyStoreSwitch = process.env[GMAIL_OS_KEYSTORE_ENV_VAR];
    setGmailKeyStore(undefined);
  });

  afterEach(() => {
    if (originalKeyStoreSwitch === undefined) {
      delete process.env[GMAIL_OS_KEYSTORE_ENV_VAR];
    } else {
      process.env[GMAIL_OS_KEYSTORE_ENV_VAR] = originalKeyStoreSwitch;
    }
    setGmailKeyStore(undefined);
  });

  it("returns undefined when the user turned the credential store off", () => {
    process.env[GMAIL_OS_KEYSTORE_ENV_VAR] = GMAIL_OS_KEYSTORE_DISABLED_VALUE;

    expect(resolveGmailKeyStore()).toBeUndefined();
  });

  it("returns an injected store even when the switch is off", () => {
    process.env[GMAIL_OS_KEYSTORE_ENV_VAR] = GMAIL_OS_KEYSTORE_DISABLED_VALUE;
    setGmailKeyStore(stubKeyStore);

    expect(resolveGmailKeyStore()).toBe(stubKeyStore);
  });

  it("restores the platform default once the injected store is cleared", () => {
    process.env[GMAIL_OS_KEYSTORE_ENV_VAR] = GMAIL_OS_KEYSTORE_DISABLED_VALUE;
    setGmailKeyStore(stubKeyStore);
    setGmailKeyStore(undefined);

    expect(resolveGmailKeyStore()).toBeUndefined();
  });

  it.skipIf(!["darwin", "linux", "win32"].includes(process.platform))(
    "builds this platform's store when nothing is overridden",
    () => {
      delete process.env[GMAIL_OS_KEYSTORE_ENV_VAR];

      // Constructing an adapter runs no command; only a read or write would reach the real store.
      expect(typeof resolveGmailKeyStore()?.readDataKey).toBe("function");
    },
  );
});
