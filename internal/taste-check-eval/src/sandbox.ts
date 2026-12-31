/** A rep's throwaway Muggle home holding its scenario's taste, and an empty repository beside it. */

import * as fs from "node:fs";
import * as os from "node:os";
import { join } from "node:path";

import { TASTE_EVAL_DEFAULT_CATEGORY, TASTE_EVAL_DEFAULT_SUBJECT, TASTE_EVAL_ROW_TIME } from "./constants.js";
import type { ITasteEvalRow, ITasteEvalSandbox } from "./types.js";

/**
 * Store a scenario's rows in a Muggle home, each with its context entry, as the profile stores them.
 * @param dataDir - The home's `.muggle-ai` directory.
 * @param rows - The rows.
 */
export function writeTasteEvalProfile(dataDir: string, rows: readonly ITasteEvalRow[]): void {
  const tasteDir = join(dataDir, "taste");
  fs.mkdirSync(tasteDir, { recursive: true });
  const preferences = rows.map((row) => ({
    id: row.id,
    subject: row.subject ?? TASTE_EVAL_DEFAULT_SUBJECT,
    statement: row.statement,
    appliesWhen: row.appliesWhen,
    category: row.category ?? TASTE_EVAL_DEFAULT_CATEGORY,
    discipline: row.discipline,
    signalCount: 1,
    lastSeenAt: TASTE_EVAL_ROW_TIME,
    firstSeenAt: TASTE_EVAL_ROW_TIME,
    createdAt: TASTE_EVAL_ROW_TIME,
    updatedAt: TASTE_EVAL_ROW_TIME,
  }));
  const contextEntries = Object.fromEntries(
    rows.map((row) => [
      row.id,
      {
        preferenceId: row.id,
        context: row.context,
        ...(row.examples ? { examples: row.examples } : {}),
        evidence: [],
        signalRefs: [],
        createdAt: TASTE_EVAL_ROW_TIME,
        updatedAt: TASTE_EVAL_ROW_TIME,
      },
    ]),
  );
  const section = { distilledAt: TASTE_EVAL_ROW_TIME, createdAt: TASTE_EVAL_ROW_TIME, updatedAt: TASTE_EVAL_ROW_TIME, preferences: preferences };
  fs.writeFileSync(join(tasteDir, "profile.json"), JSON.stringify({ userSection: section, projectSections: {} }));
  fs.writeFileSync(join(tasteDir, "context.json"), JSON.stringify({ userSection: contextEntries, projectSections: {} }));
}

/**
 * A fresh home with the rows stored, and a repository the session works in.
 * @param rows - The scenario's rows.
 * @returns The sandbox.
 */
export function createTasteEvalSandbox(rows: readonly ITasteEvalRow[]): ITasteEvalSandbox {
  const rootDir = fs.mkdtempSync(join(os.tmpdir(), "taste-check-eval-"));
  const homeDir = join(rootDir, "home");
  const dataDir = join(homeDir, ".muggle-ai");
  const repoDir = join(rootDir, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  writeTasteEvalProfile(dataDir, rows);
  return { rootDir: rootDir, homeDir: homeDir, dataDir: dataDir, repoDir: repoDir };
}

/**
 * Remove a sandbox; one a running process still holds is left for the system's temp cleanup.
 * @param sandbox - The sandbox.
 */
export function removeTasteEvalSandbox(sandbox: ITasteEvalSandbox): void {
  try {
    fs.rmSync(sandbox.rootDir, { recursive: true, force: true });
  } catch {
    return;
  }
}
