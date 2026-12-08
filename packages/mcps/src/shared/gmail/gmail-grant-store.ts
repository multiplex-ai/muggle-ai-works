/**
 * Encrypted store of Gmail grants, one file keyed by Muggle Test project id.
 *
 * The decrypted file is a single `{ version, grants }` map, mirroring the map-file
 * read/write of `cwd-keyed-cache.ts` but keyed by project id and encrypted at rest.
 */

import * as path from "node:path";

import { getDataDir } from "../data-dir.js";
import { GMAIL_DIR_NAME, GMAIL_GRANT_STORE_FILE_NAME, GMAIL_GRANT_STORE_VERSION } from "./gmail-constants.js";
import { deleteFileIfPresent, readEncryptedJsonFile, writeEncryptedJsonFile } from "./gmail-encrypted-file.js";
import type { IGmailGrant, IGmailGrantStore, IGmailGrantSummary } from "./gmail-types.js";

function grantStorePath(dataDirOverride?: string): string {
  return path.join(dataDirOverride ?? getDataDir(), GMAIL_DIR_NAME, GMAIL_GRANT_STORE_FILE_NAME);
}

async function readGrantStore(dataDirOverride?: string): Promise<IGmailGrantStore> {
  const stored = await readEncryptedJsonFile<IGmailGrantStore>(grantStorePath(dataDirOverride), dataDirOverride);
  return { version: GMAIL_GRANT_STORE_VERSION, grants: stored?.grants ?? {} };
}

function writeGrantStore(store: IGmailGrantStore, dataDirOverride?: string): Promise<void> {
  return writeEncryptedJsonFile(grantStorePath(dataDirOverride), store, dataDirOverride);
}

/**
 * Read the grant for one project.
 * @param projectId - Muggle Test project id.
 * @param dataDirOverride - Override data dir for testing.
 * @returns The grant, or undefined when the project has none.
 */
export async function readGmailGrant(projectId: string, dataDirOverride?: string): Promise<IGmailGrant | undefined> {
  return (await readGrantStore(dataDirOverride)).grants[projectId];
}

/**
 * Add or replace the grant for one project.
 * @param projectId - Muggle Test project id.
 * @param grant - The grant to store.
 * @param dataDirOverride - Override data dir for testing.
 */
export async function upsertGmailGrant(projectId: string, grant: IGmailGrant, dataDirOverride?: string): Promise<void> {
  const store = await readGrantStore(dataDirOverride);
  store.grants[projectId] = grant;
  await writeGrantStore(store, dataDirOverride);
}

/**
 * Remove the grant for one project, if any.
 * @param projectId - Muggle Test project id.
 * @param dataDirOverride - Override data dir for testing.
 * @returns True when a grant was removed, false when none existed.
 */
export async function deleteGmailGrant(projectId: string, dataDirOverride?: string): Promise<boolean> {
  const store = await readGrantStore(dataDirOverride);
  if (!(projectId in store.grants)) {
    return false;
  }
  delete store.grants[projectId];
  if (Object.keys(store.grants).length === 0) {
    deleteFileIfPresent(grantStorePath(dataDirOverride));
    return true;
  }
  await writeGrantStore(store, dataDirOverride);
  return true;
}

/**
 * List every stored grant without its refresh token.
 * @param dataDirOverride - Override data dir for testing.
 * @returns Summaries sorted by project id.
 */
export async function listGmailGrants(dataDirOverride?: string): Promise<IGmailGrantSummary[]> {
  const store = await readGrantStore(dataDirOverride);
  return Object.entries(store.grants)
    .map(([projectId, grant]) => ({
      projectId: projectId,
      emailAddress: grant.emailAddress,
      connectedAt: grant.connectedAt,
    }))
    .sort((left, right) => left.projectId.localeCompare(right.projectId));
}
