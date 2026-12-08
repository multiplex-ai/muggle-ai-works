import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GMAIL_DIR_NAME, GMAIL_GRANT_STORE_FILE_NAME } from "../shared/gmail/gmail-constants.js";
import {
  deleteGmailGrant,
  listGmailGrants,
  readGmailGrant,
  upsertGmailGrant,
} from "../shared/gmail/gmail-grant-store.js";
import type { IGmailGrant } from "../shared/gmail/gmail-types.js";

function grant(overrides: Partial<IGmailGrant> = {}): IGmailGrant {
  return { emailAddress: "a@gmail.com", refreshToken: "refresh-a", connectedAt: 1_700_000_000_000, ...overrides };
}

describe("gmail grant store", () => {
  let dataDir: string;

  function storePath(): string {
    return path.join(dataDir, GMAIL_DIR_NAME, GMAIL_GRANT_STORE_FILE_NAME);
  }

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-gmail-grant-"));
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("returns undefined for a project with no grant", async () => {
    expect(await readGmailGrant("proj_missing", dataDir)).toBeUndefined();
    expect(await listGmailGrants(dataDir)).toEqual([]);
  });

  it("stores and reads a grant per project", async () => {
    await upsertGmailGrant("proj_1", grant(), dataDir);

    expect(await readGmailGrant("proj_1", dataDir)).toEqual(grant());
  });

  it("does not persist the refresh token in plaintext", async () => {
    await upsertGmailGrant("proj_1", grant({ refreshToken: "super-secret-refresh" }), dataDir);

    expect(fs.readFileSync(storePath(), "utf-8")).not.toContain("super-secret-refresh");
  });

  it("replaces an existing grant on upsert", async () => {
    await upsertGmailGrant("proj_1", grant(), dataDir);
    await upsertGmailGrant("proj_1", grant({ emailAddress: "b@gmail.com", refreshToken: "refresh-b" }), dataDir);

    expect((await readGmailGrant("proj_1", dataDir))?.emailAddress).toBe("b@gmail.com");
    expect(await listGmailGrants(dataDir)).toHaveLength(1);
  });

  it("keeps grants for other projects when one is upserted", async () => {
    await upsertGmailGrant("proj_2", grant({ emailAddress: "two@gmail.com" }), dataDir);
    await upsertGmailGrant("proj_1", grant({ emailAddress: "one@gmail.com" }), dataDir);

    expect(await listGmailGrants(dataDir)).toEqual([
      { projectId: "proj_1", emailAddress: "one@gmail.com", connectedAt: grant().connectedAt },
      { projectId: "proj_2", emailAddress: "two@gmail.com", connectedAt: grant().connectedAt },
    ]);
  });

  it("lists summaries without the refresh token", async () => {
    await upsertGmailGrant("proj_1", grant(), dataDir);

    const summaries = await listGmailGrants(dataDir);
    expect(summaries[0]).not.toHaveProperty("refreshToken");
  });

  it("removes one grant and reports whether it existed", async () => {
    await upsertGmailGrant("proj_1", grant(), dataDir);
    await upsertGmailGrant("proj_2", grant(), dataDir);

    expect(await deleteGmailGrant("proj_1", dataDir)).toBe(true);
    expect(await readGmailGrant("proj_1", dataDir)).toBeUndefined();
    expect(await readGmailGrant("proj_2", dataDir)).toBeDefined();
    expect(await deleteGmailGrant("proj_missing", dataDir)).toBe(false);
  });

  it("removes the store file once the last grant is deleted", async () => {
    await upsertGmailGrant("proj_1", grant(), dataDir);

    expect(await deleteGmailGrant("proj_1", dataDir)).toBe(true);
    expect(fs.existsSync(storePath())).toBe(false);
  });
});
