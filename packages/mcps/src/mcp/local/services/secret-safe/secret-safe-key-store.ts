import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

import {
  MAC_KEYCHAIN_ITEM_NOT_FOUND_EXIT_CODE,
  SECRET_SAFE_DATA_KEY_BYTE_LENGTH,
  SECRET_SAFE_DPAPI_KEY_FILE_NAME,
  SECRET_SAFE_KEY_STORE_ACCOUNT,
  SECRET_SAFE_KEY_STORE_LABEL,
  SECRET_SAFE_KEY_STORE_SERVICE,
  WINDOWS_DPAPI_PROTECT_SCRIPT,
  WINDOWS_DPAPI_UNPROTECT_SCRIPT,
} from "./secret-safe-constants.js";
import { SecretSafeUnavailableError } from "./secret-safe-errors.js";
import { getSecretSafeDir, writeOwnerOnlyFileAtomically } from "./secret-safe-files.js";
import {
  SecretSafeKeyStoreBackend,
  type IKeyStoreCommandInvocation,
  type IKeyStoreCommandOutput,
  type ISecretSafeKeyStore,
  type KeyStoreCommandRunner,
} from "./secret-safe-types.js";

/**
 * Run one key-store command, feeding `stdinText` on stdin. Output is collected, never logged.
 * @param invocation - Command, arguments and stdin text.
 * @returns Exit code, stdout and stderr.
 * @throws Error when the command cannot be started (for example, it is not installed).
 */
export function runKeyStoreCommand(invocation: IKeyStoreCommandInvocation): Promise<IKeyStoreCommandOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (exitCode) => resolve({ exitCode: exitCode, stdout: stdout, stderr: stderr }));
    child.stdin.end(invocation.stdinText ?? "");
  });
}

/**
 * The key store for this OS: the macOS Keychain, libsecret on Linux, or a DPAPI blob for the current user on Windows.
 * @param platformName - `process.platform` value to pick the backend for.
 * @param runCommand - Command runner; tests pass a fake so the real store is never touched.
 * @returns The adapter.
 * @throws SecretSafeUnavailableError on any other platform.
 */
export function createSecretSafeKeyStore(
  platformName: NodeJS.Platform = process.platform,
  runCommand: KeyStoreCommandRunner = runKeyStoreCommand,
): ISecretSafeKeyStore {
  switch (platformName) {
    case "darwin":
      return createMacKeychainKeyStore(runCommand);
    case "linux":
      return createLibSecretKeyStore(runCommand);
    case "win32":
      return createWindowsDpapiKeyStore(runCommand);
    default:
      throw new SecretSafeUnavailableError(`No supported credential store on ${platformName}.`);
  }
}

/**
 * Read the safe's data key, creating and storing a fresh one the first time.
 * @param keyStore - The OS key-store adapter.
 * @returns The 32-byte data key.
 * @throws SecretSafeUnavailableError when the store cannot hold or return a valid key.
 */
export async function getOrCreateSecretSafeDataKey(keyStore: ISecretSafeKeyStore): Promise<Buffer> {
  const storedDataKey = await readDataKeyOrThrowUnavailable(keyStore);
  if (storedDataKey) {
    return storedDataKey;
  }
  const freshDataKey = randomBytes(SECRET_SAFE_DATA_KEY_BYTE_LENGTH);
  try {
    await keyStore.writeDataKey(freshDataKey);
  } catch (error) {
    throw toUnavailableError(keyStore.backend, error);
  }
  const readBackDataKey = await readDataKeyOrThrowUnavailable(keyStore);
  if (!readBackDataKey || !readBackDataKey.equals(freshDataKey)) {
    throw new SecretSafeUnavailableError(`The ${keyStore.backend} store did not keep the safe's data key.`);
  }
  return readBackDataKey;
}

/**
 * Read the safe's existing data key without creating one.
 * @param keyStore - The OS key-store adapter.
 * @returns The data key.
 * @throws SecretSafeUnavailableError when no valid key is stored.
 */
export async function readSecretSafeDataKey(keyStore: ISecretSafeKeyStore): Promise<Buffer> {
  const storedDataKey = await readDataKeyOrThrowUnavailable(keyStore);
  if (!storedDataKey) {
    throw new SecretSafeUnavailableError(`The ${keyStore.backend} store holds no data key for the safe.`);
  }
  return storedDataKey;
}

async function readDataKeyOrThrowUnavailable(keyStore: ISecretSafeKeyStore): Promise<Buffer | null> {
  let storedDataKey: Buffer | null;
  try {
    storedDataKey = await keyStore.readDataKey();
  } catch (error) {
    throw toUnavailableError(keyStore.backend, error);
  }
  if (storedDataKey && storedDataKey.length !== SECRET_SAFE_DATA_KEY_BYTE_LENGTH) {
    throw new SecretSafeUnavailableError(`The ${keyStore.backend} store returned a data key of the wrong length.`);
  }
  return storedDataKey;
}

function toUnavailableError(backend: SecretSafeKeyStoreBackend, error: unknown): SecretSafeUnavailableError {
  if (error instanceof SecretSafeUnavailableError) {
    return error;
  }
  const reason = error instanceof Error ? error.message : String(error);
  return new SecretSafeUnavailableError(`The ${backend} store is unavailable: ${reason}`);
}

function failedCommandError(commandName: string, commandOutput: IKeyStoreCommandOutput): SecretSafeUnavailableError {
  return new SecretSafeUnavailableError(
    `${commandName} exited with code ${commandOutput.exitCode}: ${commandOutput.stderr.trim() || "no error output"}`,
  );
}

function createMacKeychainKeyStore(runCommand: KeyStoreCommandRunner): ISecretSafeKeyStore {
  return {
    backend: SecretSafeKeyStoreBackend.MacKeychain,
    readDataKey: async () => {
      const commandOutput = await runCommand({
        command: "security",
        args: ["find-generic-password", "-s", SECRET_SAFE_KEY_STORE_SERVICE, "-a", SECRET_SAFE_KEY_STORE_ACCOUNT, "-w"],
      });
      if (commandOutput.exitCode === MAC_KEYCHAIN_ITEM_NOT_FOUND_EXIT_CODE) {
        return null;
      }
      if (commandOutput.exitCode !== 0) {
        throw failedCommandError("security find-generic-password", commandOutput);
      }
      return Buffer.from(commandOutput.stdout.trim(), "hex");
    },
    writeDataKey: async (dataKey) => {
      // `security -i` reads the command from stdin, keeping the key out of the process list.
      const commandOutput = await runCommand({
        command: "security",
        args: ["-i"],
        stdinText:
          `add-generic-password -U -s ${SECRET_SAFE_KEY_STORE_SERVICE} -a ${SECRET_SAFE_KEY_STORE_ACCOUNT} ` +
          `-w ${dataKey.toString("hex")}\n`,
      });
      if (commandOutput.exitCode !== 0) {
        throw failedCommandError("security add-generic-password", commandOutput);
      }
    },
  };
}

function createLibSecretKeyStore(runCommand: KeyStoreCommandRunner): ISecretSafeKeyStore {
  return {
    backend: SecretSafeKeyStoreBackend.LibSecret,
    readDataKey: async () => {
      const commandOutput = await runCommand({
        command: "secret-tool",
        args: ["lookup", "service", SECRET_SAFE_KEY_STORE_SERVICE, "account", SECRET_SAFE_KEY_STORE_ACCOUNT],
      });
      const storedHex = commandOutput.stdout.trim();
      // secret-tool exits 1 with no output when nothing matches.
      if (commandOutput.exitCode !== 0 && storedHex === "" && commandOutput.stderr.trim() === "") {
        return null;
      }
      if (commandOutput.exitCode !== 0) {
        throw failedCommandError("secret-tool lookup", commandOutput);
      }
      return Buffer.from(storedHex, "hex");
    },
    writeDataKey: async (dataKey) => {
      const commandOutput = await runCommand({
        command: "secret-tool",
        args: [
          "store",
          `--label=${SECRET_SAFE_KEY_STORE_LABEL}`,
          "service",
          SECRET_SAFE_KEY_STORE_SERVICE,
          "account",
          SECRET_SAFE_KEY_STORE_ACCOUNT,
        ],
        stdinText: dataKey.toString("hex"),
      });
      if (commandOutput.exitCode !== 0) {
        throw failedCommandError("secret-tool store", commandOutput);
      }
    },
  };
}

function createWindowsDpapiKeyStore(runCommand: KeyStoreCommandRunner): ISecretSafeKeyStore {
  const blobPath = path.join(getSecretSafeDir(), SECRET_SAFE_DPAPI_KEY_FILE_NAME);
  const runPowerShell = (script: string, stdinText: string) =>
    runCommand({
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", script],
      stdinText: stdinText,
    });
  return {
    backend: SecretSafeKeyStoreBackend.WindowsDpapi,
    readDataKey: async () => {
      if (!fs.existsSync(blobPath)) {
        return null;
      }
      const commandOutput = await runPowerShell(WINDOWS_DPAPI_UNPROTECT_SCRIPT, fs.readFileSync(blobPath, "utf8"));
      if (commandOutput.exitCode !== 0) {
        throw failedCommandError("DPAPI unprotect", commandOutput);
      }
      return Buffer.from(commandOutput.stdout.trim(), "base64");
    },
    writeDataKey: async (dataKey) => {
      const commandOutput = await runPowerShell(WINDOWS_DPAPI_PROTECT_SCRIPT, dataKey.toString("base64"));
      if (commandOutput.exitCode !== 0 || commandOutput.stdout.trim() === "") {
        throw failedCommandError("DPAPI protect", commandOutput);
      }
      writeOwnerOnlyFileAtomically(blobPath, commandOutput.stdout.trim());
    },
  };
}
