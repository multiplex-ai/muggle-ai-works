import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GMAIL_CLIENT_CONFIG_FILE_NAME, GMAIL_DIR_NAME } from "../shared/gmail/gmail-constants.js";
import {
  deleteGmailClientConfig,
  readGmailClientConfig,
  writeGmailClientConfig,
} from "../shared/gmail/gmail-client-config-store.js";

describe("gmail client config store", () => {
  let dataDir: string;

  function configPath(): string {
    return path.join(dataDir, GMAIL_DIR_NAME, GMAIL_CLIENT_CONFIG_FILE_NAME);
  }

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-gmail-client-"));
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("returns undefined when nothing is stored", async () => {
    expect(await readGmailClientConfig(dataDir)).toBeUndefined();
  });

  it("round-trips the client id and secret", async () => {
    await writeGmailClientConfig({ clientId: "client-123.apps.googleusercontent.com", clientSecret: "shh-secret" }, dataDir);

    expect(await readGmailClientConfig(dataDir)).toEqual({
      clientId: "client-123.apps.googleusercontent.com",
      clientSecret: "shh-secret",
    });
  });

  it("does not persist the client secret in plaintext", async () => {
    await writeGmailClientConfig({ clientId: "client-123", clientSecret: "shh-secret" }, dataDir);

    expect(fs.readFileSync(configPath(), "utf-8")).not.toContain("shh-secret");
  });

  it.skipIf(process.platform === "win32")("keeps the config file owner-only", async () => {
    await writeGmailClientConfig({ clientId: "client-123", clientSecret: "shh-secret" }, dataDir);

    expect(fs.statSync(configPath()).mode & 0o777).toBe(0o600);
  });

  it("treats a partial record as absent", async () => {
    await writeGmailClientConfig({ clientId: "client-123", clientSecret: "" }, dataDir);

    expect(await readGmailClientConfig(dataDir)).toBeUndefined();
  });

  it("deletes the stored client", async () => {
    await writeGmailClientConfig({ clientId: "client-123", clientSecret: "shh-secret" }, dataDir);

    deleteGmailClientConfig(dataDir);

    expect(await readGmailClientConfig(dataDir)).toBeUndefined();
    expect(fs.existsSync(configPath())).toBe(false);
  });
});
