/**
 * The local safe: AES-256-GCM sealing, the index store, the OS key-store adapters (driven through a fake command
 * runner, never the real keychain), dotenv file entries, and resolving `safe:<name>` refs into runner env vars.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const homeDirState = vi.hoisted(() => ({ path: "" }));

vi.mock("../shared/data-dir.js", () => ({
  getDataDir: () => homeDirState.path,
}));

import {
  applySafeRefsToEnv,
  createSecretSafeKeyStore,
  findSecretSafeEntry,
  getOrCreateSecretSafeDataKey,
  getSecretSafeIndexPath,
  listSecretSafeEntries,
  openSealedSecretValue,
  parseSecretSafeRef,
  putSecretSafeEntry,
  readDotenvValue,
  readSecretSafeDataKey,
  removeSecretSafeEntry,
  resolveSecretSafeRef,
  sealSecretValue,
  SecretSafeEntryKind,
  SecretSafeKeyStoreBackend,
  SecretSafeRefError,
  SecretSafeUnavailableError,
  toSafeRefEnvName,
  type IKeyStoreCommandInvocation,
  type IKeyStoreCommandOutput,
  type ISecretSafeKeyStore,
} from "../mcp/local/services/secret-safe/index.js";

const SENTINEL_VALUE = "sentinel-Zq7!value-never-leaks";

function createInMemoryKeyStore(): ISecretSafeKeyStore {
  let storedDataKey: Buffer | null = null;
  return {
    backend: SecretSafeKeyStoreBackend.LibSecret,
    readDataKey: async () => storedDataKey,
    writeDataKey: async (dataKey) => {
      storedDataKey = Buffer.from(dataKey);
    },
  };
}

beforeEach(() => {
  homeDirState.path = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-secret-safe-"));
});

afterEach(() => {
  fs.rmSync(homeDirState.path, { recursive: true, force: true });
});

describe("sealSecretValue / openSealedSecretValue", () => {
  it("round-trips a value under a fresh nonce each time", () => {
    const dataKey = randomBytes(32);
    const firstSeal = sealSecretValue(SENTINEL_VALUE, dataKey, "login_password");
    const secondSeal = sealSecretValue(SENTINEL_VALUE, dataKey, "login_password");

    expect(openSealedSecretValue(firstSeal, dataKey, "login_password")).toBe(SENTINEL_VALUE);
    expect(firstSeal.nonce).not.toBe(secondSeal.nonce);
    expect(JSON.stringify(firstSeal)).not.toContain(SENTINEL_VALUE);
  });

  it("refuses to open under another key, another entry name, or a tampered ciphertext", () => {
    const dataKey = randomBytes(32);
    const sealedValue = sealSecretValue(SENTINEL_VALUE, dataKey, "login_password");
    const tamperedCiphertext = Buffer.from(sealedValue.ciphertext, "base64");
    tamperedCiphertext[0] ^= 1;

    expect(() => openSealedSecretValue(sealedValue, randomBytes(32), "login_password")).toThrow();
    expect(() => openSealedSecretValue(sealedValue, dataKey, "other_entry")).toThrow();
    expect(() =>
      openSealedSecretValue({ ...sealedValue, ciphertext: tamperedCiphertext.toString("base64") }, dataKey, "login_password"),
    ).toThrow();
  });
});

describe("secret safe store", () => {
  it("adds, replaces keeping the creation time, lists without ciphertext, and removes", () => {
    const dataKey = randomBytes(32);
    expect(putSecretSafeEntry({
      name: "login_password",
      description: "Admin login",
      kind: SecretSafeEntryKind.Value,
      sealedValue: sealSecretValue("first", dataKey, "login_password"),
    })).toEqual({ isReplaced: false });
    const createdAt = findSecretSafeEntry("login_password")?.createdAt;

    expect(putSecretSafeEntry({
      name: "login_password",
      description: "Admin login, rotated",
      kind: SecretSafeEntryKind.Value,
      sealedValue: sealSecretValue("second", dataKey, "login_password"),
    })).toEqual({ isReplaced: true });

    const listed = listSecretSafeEntries();
    expect(listed).toEqual([
      expect.objectContaining({
        name: "login_password",
        ref: "safe:login_password",
        description: "Admin login, rotated",
        kind: SecretSafeEntryKind.Value,
      }),
    ]);
    expect(Object.keys(listed[0]).sort()).toEqual(["description", "kind", "name", "ref", "updatedAt"]);
    expect(findSecretSafeEntry("login_password")?.createdAt).toBe(createdAt);

    expect(removeSecretSafeEntry("login_password")).toBe(true);
    expect(removeSecretSafeEntry("login_password")).toBe(false);
    expect(listSecretSafeEntries()).toEqual([]);
  });

  it("never writes a plaintext value into the index file", () => {
    putSecretSafeEntry({
      name: "login_password",
      description: "Admin login",
      kind: SecretSafeEntryKind.Value,
      sealedValue: sealSecretValue(SENTINEL_VALUE, randomBytes(32), "login_password"),
    });
    expect(fs.readFileSync(getSecretSafeIndexPath(), "utf8")).not.toContain(SENTINEL_VALUE);
  });
});

describe("key-store adapters", () => {
  function createRecordingRunner(replies: IKeyStoreCommandOutput[]) {
    const invocations: IKeyStoreCommandInvocation[] = [];
    const runCommand = async (invocation: IKeyStoreCommandInvocation): Promise<IKeyStoreCommandOutput> => {
      invocations.push(invocation);
      return replies.shift() ?? { exitCode: 0, stdout: "", stderr: "" };
    };
    return { invocations: invocations, runCommand: runCommand };
  }

  it("macOS: reads with find-generic-password and writes through `security -i` on stdin", async () => {
    const dataKey = randomBytes(32);
    const recording = createRecordingRunner([
      { exitCode: 44, stdout: "", stderr: "not found" },
      { exitCode: 0, stdout: "", stderr: "" },
      { exitCode: 0, stdout: `${dataKey.toString("hex")}\n`, stderr: "" },
    ]);
    const keyStore = createSecretSafeKeyStore("darwin", recording.runCommand);

    expect(keyStore.backend).toBe(SecretSafeKeyStoreBackend.MacKeychain);
    expect(await keyStore.readDataKey()).toBeNull();
    await keyStore.writeDataKey(dataKey);
    expect(await keyStore.readDataKey()).toEqual(dataKey);

    expect(recording.invocations[0]).toMatchObject({ command: "security", args: expect.arrayContaining(["find-generic-password", "-w"]) });
    expect(recording.invocations[1]).toMatchObject({ command: "security", args: ["-i"] });
    expect(recording.invocations[1].stdinText).toContain(dataKey.toString("hex"));
    for (const invocation of recording.invocations) {
      expect(invocation.args.join(" ")).not.toContain(dataKey.toString("hex"));
    }
  });

  it("Linux: looks up and stores with secret-tool, the key on stdin", async () => {
    const dataKey = randomBytes(32);
    const recording = createRecordingRunner([
      { exitCode: 1, stdout: "", stderr: "" },
      { exitCode: 0, stdout: "", stderr: "" },
    ]);
    const keyStore = createSecretSafeKeyStore("linux", recording.runCommand);

    expect(await keyStore.readDataKey()).toBeNull();
    await keyStore.writeDataKey(dataKey);

    expect(recording.invocations[0]).toMatchObject({ command: "secret-tool", args: expect.arrayContaining(["lookup"]) });
    expect(recording.invocations[1]).toMatchObject({ command: "secret-tool", args: expect.arrayContaining(["store"]) });
    expect(recording.invocations[1].stdinText).toBe(dataKey.toString("hex"));
    expect(recording.invocations[1].args.join(" ")).not.toContain(dataKey.toString("hex"));
  });

  it("Windows: wraps the key with DPAPI through PowerShell and keeps only the blob on disk", async () => {
    const dataKey = randomBytes(32);
    const protectedBlob = Buffer.from("dpapi-blob").toString("base64");
    const recording = createRecordingRunner([
      { exitCode: 0, stdout: protectedBlob, stderr: "" },
      { exitCode: 0, stdout: dataKey.toString("base64"), stderr: "" },
    ]);
    const keyStore = createSecretSafeKeyStore("win32", recording.runCommand);

    expect(await keyStore.readDataKey()).toBeNull();
    await keyStore.writeDataKey(dataKey);
    expect(await keyStore.readDataKey()).toEqual(dataKey);

    expect(recording.invocations[0].command).toBe("powershell.exe");
    expect(recording.invocations[0].args.join(" ")).toContain("Protect(");
    expect(recording.invocations[0].stdinText).toBe(dataKey.toString("base64"));
    expect(recording.invocations[1].args.join(" ")).toContain("Unprotect(");
    expect(recording.invocations[1].stdinText).toBe(protectedBlob);
    const blobOnDisk = fs.readFileSync(path.join(homeDirState.path, "safe", "data-key.dpapi"), "utf8");
    expect(blobOnDisk).toBe(protectedBlob);
    expect(blobOnDisk).not.toContain(dataKey.toString("base64"));
  });

  it("reports an unsupported platform or a missing command as unavailable", async () => {
    expect(() => createSecretSafeKeyStore("aix")).toThrow(SecretSafeUnavailableError);

    const missingCommandStore = createSecretSafeKeyStore("linux", async () => {
      throw Object.assign(new Error("spawn secret-tool ENOENT"), { code: "ENOENT" });
    });
    await expect(getOrCreateSecretSafeDataKey(missingCommandStore)).rejects.toBeInstanceOf(SecretSafeUnavailableError);
  });

  it("creates the data key once and reads the same key afterwards", async () => {
    const keyStore = createInMemoryKeyStore();
    await expect(readSecretSafeDataKey(keyStore)).rejects.toBeInstanceOf(SecretSafeUnavailableError);
    const createdKey = await getOrCreateSecretSafeDataKey(keyStore);
    expect(createdKey).toHaveLength(32);
    expect(await getOrCreateSecretSafeDataKey(keyStore)).toEqual(createdKey);
  });

  it("refuses a store that does not keep the key it was given", async () => {
    const forgetfulStore: ISecretSafeKeyStore = {
      backend: SecretSafeKeyStoreBackend.MacKeychain,
      readDataKey: async () => null,
      writeDataKey: async () => undefined,
    };
    await expect(getOrCreateSecretSafeDataKey(forgetfulStore)).rejects.toBeInstanceOf(SecretSafeUnavailableError);
  });
});

describe("readDotenvValue", () => {
  it("reads plain, exported, quoted and commented assignments, last one winning", () => {
    const envPath = path.join(homeDirState.path, ".env");
    fs.writeFileSync(
      envPath,
      [
        "# comment",
        "PLAIN=one",
        "export EXPORTED=two",
        'DOUBLE="three # not a comment"',
        "SINGLE='four'",
        "INLINE=five # trailing comment",
        "PLAIN=six",
      ].join("\n"),
    );

    expect(readDotenvValue(envPath, "PLAIN")).toBe("six");
    expect(readDotenvValue(envPath, "EXPORTED")).toBe("two");
    expect(readDotenvValue(envPath, "DOUBLE")).toBe("three # not a comment");
    expect(readDotenvValue(envPath, "SINGLE")).toBe("four");
    expect(readDotenvValue(envPath, "INLINE")).toBe("five");
    expect(readDotenvValue(envPath, "MISSING")).toBeUndefined();
  });
});

describe("safe refs", () => {
  it("parses refs and maps field names to MUGGLE_SAFE_ variables", () => {
    expect(parseSecretSafeRef("safe:login_password")).toBe("login_password");
    expect(() => parseSecretSafeRef("login_password")).toThrow(SecretSafeRefError);
    expect(toSafeRefEnvName("devto_password")).toBe("MUGGLE_SAFE_DEVTO_PASSWORD");
  });

  it("resolves a sealed value and a dotenv file entry into env vars, returning names only", async () => {
    const keyStore = createInMemoryKeyStore();
    const dataKey = await getOrCreateSecretSafeDataKey(keyStore);
    putSecretSafeEntry({
      name: "login_password",
      description: "Admin login",
      kind: SecretSafeEntryKind.Value,
      sealedValue: sealSecretValue(SENTINEL_VALUE, dataKey, "login_password"),
    });
    const envPath = path.join(homeDirState.path, ".env");
    fs.writeFileSync(envPath, `API_TOKEN=${SENTINEL_VALUE}-file\n`);
    putSecretSafeEntry({
      name: "api_token",
      description: "API token",
      kind: SecretSafeEntryKind.File,
      filePath: envPath,
      fileKey: "API_TOKEN",
    });

    const envApplication = await applySafeRefsToEnv(
      { PATH: "/bin" },
      { login_password: "safe:login_password", token: "safe:api_token" },
      keyStore,
    );

    expect(envApplication.env.MUGGLE_SAFE_LOGIN_PASSWORD).toBe(SENTINEL_VALUE);
    expect(envApplication.env.MUGGLE_SAFE_TOKEN).toBe(`${SENTINEL_VALUE}-file`);
    expect(envApplication.env.PATH).toBe("/bin");
    expect(envApplication.appliedNames).toEqual(["MUGGLE_SAFE_LOGIN_PASSWORD", "MUGGLE_SAFE_TOKEN"]);
    expect(JSON.stringify(envApplication.appliedNames)).not.toContain(SENTINEL_VALUE);
  });

  it("names the ref, never a value, when an entry is missing or its file key is gone", async () => {
    const keyStore = createInMemoryKeyStore();
    await expect(resolveSecretSafeRef("safe:absent", keyStore)).rejects.toThrow("safe:absent names no entry");

    const envPath = path.join(homeDirState.path, ".env");
    fs.writeFileSync(envPath, "OTHER=1\n");
    putSecretSafeEntry({ name: "gone", description: "d", kind: SecretSafeEntryKind.File, filePath: envPath, fileKey: "API_TOKEN" });
    await expect(resolveSecretSafeRef("safe:gone", keyStore)).rejects.toBeInstanceOf(SecretSafeRefError);
  });

  it("leaves the env untouched when no refs are given", async () => {
    const envApplication = await applySafeRefsToEnv({ PATH: "/bin" }, undefined);
    expect(envApplication).toEqual({ env: { PATH: "/bin" }, appliedNames: [] });
  });
});
