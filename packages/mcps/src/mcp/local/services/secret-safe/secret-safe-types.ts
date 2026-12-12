/** How a safe entry holds its value. */
export enum SecretSafeEntryKind {
  /** The value itself, sealed with the safe's data key. */
  Value = "value",
  /** A key in a dotenv file on this machine; the value stays in that file. */
  File = "file",
  /** Several named values, each sealed: an account or a payment card an input request saved. */
  Fields = "fields",
}

/** OS credential store holding the safe's data key. */
export enum SecretSafeKeyStoreBackend {
  MacKeychain = "mac-keychain",
  LibSecret = "libsecret",
  WindowsDpapi = "windows-dpapi",
}

/** One value sealed with AES-256-GCM, each part base64. */
export interface ISealedSecretValue {
  nonce: string;
  ciphertext: string;
  authTag: string;
}

/** One entry in the local safe: ciphertext or a dotenv file reference, never a plaintext value. */
export interface ISecretSafeEntry {
  name: string;
  description: string;
  kind: SecretSafeEntryKind;
  /** Present for a `Value` entry. */
  sealedValue?: ISealedSecretValue;
  /** Absolute dotenv file path, present for a `File` entry. */
  filePath?: string;
  /** Key read from `filePath`, present for a `File` entry. */
  fileKey?: string;
  /** Field name to its sealed value, present for a `Fields` entry. */
  sealedFields?: Record<string, ISealedSecretValue>;
  /** What a `Fields` entry holds: `account` or `payment_card`. */
  secretKind?: string;
  /** The site a `Fields` entry belongs to. */
  site?: string;
  /** What the person recognises a `Fields` entry by, never a value. */
  hint?: string;
  createdAt: string;
  updatedAt: string;
}

/** The safe's index file. */
export interface ISecretSafeIndex {
  version: number;
  entries: ISecretSafeEntry[];
}

/**
 * A safe entry as tools list it: no ciphertext and no file location.
 *
 * Output shape: `{ name: "devto_password", ref: "safe:devto_password", description: "dev.to login", kind: "value", updatedAt: "2026-12-06T10:00:00.000Z" }`
 */
export interface ISecretSafeEntrySummary {
  name: string;
  ref: string;
  description: string;
  kind: SecretSafeEntryKind;
  updatedAt: string;
}

/** Fields a caller supplies to add or replace a safe entry; timestamps are set by the store. */
export type SecretSafeEntryDraft = Omit<ISecretSafeEntry, "createdAt" | "updatedAt">;

/** Outcome of adding or replacing one safe entry. */
export interface ISecretSafePutOutcome {
  isReplaced: boolean;
}

/** One OS command a key-store adapter runs. */
export interface IKeyStoreCommandInvocation {
  command: string;
  args: string[];
  /** Written to the command's stdin, so key material never appears in its argument list. */
  stdinText?: string;
}

/** Exit code and output of one key-store command. */
export interface IKeyStoreCommandOutput {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

/** Runs a key-store command; rejects when the command cannot be started at all. */
export type KeyStoreCommandRunner = (invocation: IKeyStoreCommandInvocation) => Promise<IKeyStoreCommandOutput>;

/** Reads and writes the safe's data key in an OS credential store. */
export interface ISecretSafeKeyStore {
  backend: SecretSafeKeyStoreBackend;
  /** The stored data key, or null when none has been stored yet. */
  readDataKey: () => Promise<Buffer | null>;
  writeDataKey: (dataKey: Buffer) => Promise<void>;
}

/** Environment with resolved safe values set, and the variable names applied. */
export interface ISafeRefEnvApplication {
  env: NodeJS.ProcessEnv;
  appliedNames: string[];
}
