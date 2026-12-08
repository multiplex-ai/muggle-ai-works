import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SecretSafeUnavailableError } from "../mcp/local/services/secret-safe/secret-safe-errors.js";
import type { ISecretSafeKeyStore } from "../mcp/local/services/secret-safe/secret-safe-types.js";
import { SecretSafeKeyStoreBackend } from "../mcp/local/services/secret-safe/secret-safe-types.js";
import {
  clearGmailLocalKeyCache,
  decryptGmailPayload,
  encryptGmailPayload,
  getOrCreateGmailLocalKey,
  GmailKeyUnavailableError,
} from "../shared/gmail/gmail-cipher.js";
import {
  GMAIL_DIR_NAME,
  GMAIL_GRANT_STORE_FILE_NAME,
  GMAIL_LOCAL_KEY_BYTES,
  GMAIL_LOCAL_KEY_FILE_NAME,
  GMAIL_OS_KEYSTORE_DISABLED_VALUE,
  GMAIL_OS_KEYSTORE_ENV_VAR,
} from "../shared/gmail/gmail-constants.js";
import { setGmailKeyStore } from "../shared/gmail/gmail-key-store.js";

interface IFakeKeyStore extends ISecretSafeKeyStore {
  storedKey: Buffer | null;
  readCount: number;
  writeCount: number;
}

function createFakeKeyStore(initialKey: Buffer | null = null): IFakeKeyStore {
  const keyStore: IFakeKeyStore = {
    backend: SecretSafeKeyStoreBackend.MacKeychain,
    storedKey: initialKey,
    readCount: 0,
    writeCount: 0,
    readDataKey: async () => {
      keyStore.readCount += 1;
      return keyStore.storedKey;
    },
    writeDataKey: async (dataKey) => {
      keyStore.writeCount += 1;
      keyStore.storedKey = dataKey;
    },
  };
  return keyStore;
}

function createUnreachableKeyStore(): ISecretSafeKeyStore {
  return {
    backend: SecretSafeKeyStoreBackend.LibSecret,
    readDataKey: async () => {
      throw new SecretSafeUnavailableError("no D-Bus session");
    },
    writeDataKey: async () => {
      throw new SecretSafeUnavailableError("no D-Bus session");
    },
  };
}

describe("gmail cipher", () => {
  let dataDir: string;
  let originalKeyStoreSwitch: string | undefined;

  function keyPath(): string {
    return path.join(dataDir, GMAIL_DIR_NAME, GMAIL_LOCAL_KEY_FILE_NAME);
  }

  function writeEncryptedGrantStubFile(): void {
    fs.mkdirSync(path.join(dataDir, GMAIL_DIR_NAME), { recursive: true });
    fs.writeFileSync(path.join(dataDir, GMAIL_DIR_NAME, GMAIL_GRANT_STORE_FILE_NAME), "{}");
  }

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-gmail-cipher-"));
    // A test run must never reach the machine's real credential store.
    originalKeyStoreSwitch = process.env[GMAIL_OS_KEYSTORE_ENV_VAR];
    process.env[GMAIL_OS_KEYSTORE_ENV_VAR] = GMAIL_OS_KEYSTORE_DISABLED_VALUE;
    clearGmailLocalKeyCache();
    setGmailKeyStore(undefined);
  });

  afterEach(() => {
    if (originalKeyStoreSwitch === undefined) {
      delete process.env[GMAIL_OS_KEYSTORE_ENV_VAR];
    } else {
      process.env[GMAIL_OS_KEYSTORE_ENV_VAR] = originalKeyStoreSwitch;
    }
    setGmailKeyStore(undefined);
    clearGmailLocalKeyCache();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  describe("with the OS credential store turned off", () => {
    it("round-trips a secret through encrypt and decrypt", async () => {
      const secret = "refresh-token-1//abcDEF.with_punct";
      const envelope = await encryptGmailPayload(secret, dataDir);

      expect(envelope).not.toContain(secret);
      expect(await decryptGmailPayload(envelope, dataDir)).toBe(secret);
    });

    it("creates a 32-byte local key file on first use", async () => {
      expect(fs.existsSync(keyPath())).toBe(false);

      const key = await getOrCreateGmailLocalKey(dataDir);

      expect(key).toHaveLength(GMAIL_LOCAL_KEY_BYTES);
      expect(fs.existsSync(keyPath())).toBe(true);
    });

    it("reuses the same key across calls and across a cache reset", async () => {
      const first = await getOrCreateGmailLocalKey(dataDir);
      clearGmailLocalKeyCache();
      const second = await getOrCreateGmailLocalKey(dataDir);

      expect(second.equals(first)).toBe(true);
    });

    it.skipIf(process.platform === "win32")("keeps the key file owner-only", async () => {
      await getOrCreateGmailLocalKey(dataDir);

      expect(fs.statSync(keyPath()).mode & 0o777).toBe(0o600);
    });

    it("produces a fresh nonce per encryption", async () => {
      const first = await encryptGmailPayload("same", dataDir);
      const second = await encryptGmailPayload("same", dataDir);

      expect(first).not.toBe(second);
      expect(await decryptGmailPayload(first, dataDir)).toBe("same");
      expect(await decryptGmailPayload(second, dataDir)).toBe("same");
    });

    it("rejects a tampered ciphertext", async () => {
      const envelope = await encryptGmailPayload("secret", dataDir);
      const [iv, tag, cipherText] = envelope.split(".");
      const flipped = Buffer.from(cipherText, "base64");
      flipped[0] ^= 0xff;
      const tampered = [iv, tag, flipped.toString("base64")].join(".");

      await expect(decryptGmailPayload(tampered, dataDir)).rejects.toThrow();
    });

    it("rejects a malformed envelope", async () => {
      await expect(decryptGmailPayload("not-an-envelope", dataDir)).rejects.toThrow(/envelope/i);
    });

    it("cannot decrypt with a different install key", async () => {
      const envelope = await encryptGmailPayload("secret", dataDir);
      const otherDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-gmail-cipher-other-"));
      try {
        await expect(decryptGmailPayload(envelope, otherDataDir)).rejects.toThrow();
      } finally {
        fs.rmSync(otherDataDir, { recursive: true, force: true });
      }
    });

    it("rejects a key file that is not 32 bytes", async () => {
      fs.mkdirSync(path.join(dataDir, GMAIL_DIR_NAME), { recursive: true });
      fs.writeFileSync(keyPath(), Buffer.from("short").toString("base64"));

      await expect(getOrCreateGmailLocalKey(dataDir)).rejects.toThrow(/corrupt/i);
    });
  });

  describe("with an OS credential store", () => {
    it("keeps a new key in the credential store and writes no key file", async () => {
      const keyStore = createFakeKeyStore();
      setGmailKeyStore(keyStore);

      const key = await getOrCreateGmailLocalKey(dataDir);

      expect(key).toHaveLength(GMAIL_LOCAL_KEY_BYTES);
      expect(keyStore.storedKey?.equals(key)).toBe(true);
      expect(fs.existsSync(keyPath())).toBe(false);
    });

    it("reads an existing credential-store key instead of minting one", async () => {
      const storedKey = Buffer.alloc(GMAIL_LOCAL_KEY_BYTES, 7);
      const keyStore = createFakeKeyStore(storedKey);
      setGmailKeyStore(keyStore);

      const key = await getOrCreateGmailLocalKey(dataDir);

      expect(key.equals(storedKey)).toBe(true);
      expect(keyStore.writeCount).toBe(0);
    });

    it("encrypts under the credential-store key so a second process decrypts with it", async () => {
      const keyStore = createFakeKeyStore();
      setGmailKeyStore(keyStore);
      const envelope = await encryptGmailPayload("refresh-token", dataDir);

      clearGmailLocalKeyCache();

      expect(await decryptGmailPayload(envelope, dataDir)).toBe("refresh-token");
    });

    it("asks the credential store once per process", async () => {
      const keyStore = createFakeKeyStore();
      setGmailKeyStore(keyStore);

      await Promise.all([getOrCreateGmailLocalKey(dataDir), getOrCreateGmailLocalKey(dataDir)]);
      await getOrCreateGmailLocalKey(dataDir);

      expect(keyStore.writeCount).toBe(1);
    });

    it("prefers an existing key file, since that is what the data was encrypted under", async () => {
      const legacyKey = await getOrCreateGmailLocalKey(dataDir);
      clearGmailLocalKeyCache();
      const keyStore = createFakeKeyStore();
      setGmailKeyStore(keyStore);

      const key = await getOrCreateGmailLocalKey(dataDir);

      expect(key.equals(legacyKey)).toBe(true);
      expect(keyStore.readCount).toBe(0);
    });

    it("falls back to a key file on a fresh install when the store is unreachable", async () => {
      setGmailKeyStore(createUnreachableKeyStore());

      const key = await getOrCreateGmailLocalKey(dataDir);

      expect(key).toHaveLength(GMAIL_LOCAL_KEY_BYTES);
      expect(fs.existsSync(keyPath())).toBe(true);
    });

    it("refuses to mint a new key over existing encrypted data when the store is unreachable", async () => {
      writeEncryptedGrantStubFile();
      setGmailKeyStore(createUnreachableKeyStore());

      await expect(getOrCreateGmailLocalKey(dataDir)).rejects.toBeInstanceOf(GmailKeyUnavailableError);
      expect(fs.existsSync(keyPath())).toBe(false);
    });

    it("names the cause and the way out when it refuses", async () => {
      writeEncryptedGrantStubFile();
      setGmailKeyStore(createUnreachableKeyStore());

      await expect(getOrCreateGmailLocalKey(dataDir)).rejects.toThrow(/no D-Bus session.*muggle gmail connect/s);
    });

    it("retries the credential store after a refusal instead of caching the failure", async () => {
      writeEncryptedGrantStubFile();
      setGmailKeyStore(createUnreachableKeyStore());
      await expect(getOrCreateGmailLocalKey(dataDir)).rejects.toBeInstanceOf(GmailKeyUnavailableError);

      const recoveredKey = Buffer.alloc(GMAIL_LOCAL_KEY_BYTES, 3);
      setGmailKeyStore(createFakeKeyStore(recoveredKey));

      expect((await getOrCreateGmailLocalKey(dataDir)).equals(recoveredKey)).toBe(true);
    });
  });
});
