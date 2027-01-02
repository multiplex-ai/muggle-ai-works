import { randomBytes } from "crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { DECLARED_TASK_ID_PREFIX, DELIVERABLE_STATES_BY_KIND, LEDGER_FILE_EXTENSION, TASK_ID_PATTERN } from "../constants.js";
import { clipText } from "../text.js";
import { enumValueOf, optionalString } from "../../watch/field-parsers.js";
import { DeliverableKind, DeliverableState, LedgerEntryKind, type DeclaredTask, type Deliverable, type LedgerEntry } from "../types.js";

/** A fresh id for a task the user or a session declares without naming one. */
export function createDeclaredTaskId(): string {
  return `${DECLARED_TASK_ID_PREFIX}${randomBytes(4).toString("hex")}`;
}

/** Whether `taskId` can name a ledger file. */
export function isDeclaredTaskId(taskId: string): boolean {
  return TASK_ID_PATTERN.test(taskId);
}

/**
 * Append one declaration to a task's ledger, creating the ledger on first use.
 *
 * @throws When `taskId` cannot name a ledger file.
 */
export function appendLedgerEntry(ledgerDir: string, taskId: string, entry: LedgerEntry): void {
  if (!isDeclaredTaskId(taskId)) throw new Error(`task id must be lowercase letters, digits and dashes (got "${taskId}")`);
  mkdirSync(ledgerDir, { recursive: true });
  appendFileSync(join(ledgerDir, `${taskId}${LEDGER_FILE_EXTENSION}`), `${JSON.stringify(entry)}\n`, "utf-8");
}

/** The id a deliverable keeps across declarations: a PR by its link, anything else by its kind and title. */
export function deliverableIdOf(kind: DeliverableKind, title: string, link: string | undefined): string {
  if (kind === DeliverableKind.PullRequest && link !== undefined) return `${kind}:${link}`;
  return `${kind}:${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

// Ledger lines are written by any session; each is checked field by field and an unreadable one is skipped.
function parseLedgerLine(line: string): LedgerEntry | undefined {
  let raw: Record<string, unknown>;
  try {
    const parsed = JSON.parse(line) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
    raw = parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const at = optionalString(raw.at);
  if (at === undefined || Number.isNaN(Date.parse(at))) return undefined;
  const kind = enumValueOf(LedgerEntryKind, raw.kind);
  if (kind === LedgerEntryKind.Task) {
    const goal = optionalString(raw.goal);
    return goal === undefined ? undefined : { kind: kind, at: at, goal: clipText(goal) };
  }
  if (kind === LedgerEntryKind.Deliverable) {
    const deliverableKind = enumValueOf(DeliverableKind, raw.deliverableKind);
    const state = enumValueOf(DeliverableState, raw.state);
    const title = optionalString(raw.title);
    if (deliverableKind === undefined || state === undefined || title === undefined) return undefined;
    if (!DELIVERABLE_STATES_BY_KIND[deliverableKind].includes(state)) return undefined;
    const link = optionalString(raw.link);
    return { kind: kind, at: at, deliverableKind: deliverableKind, title: clipText(title), state: state, ...(link === undefined ? {} : { link: link }) };
  }
  if (kind === LedgerEntryKind.Parent) {
    const parentId = raw.parentId === null ? null : optionalString(raw.parentId);
    return parentId === undefined ? undefined : { kind: kind, at: at, parentId: parentId };
  }
  if (kind === LedgerEntryKind.Session) {
    const sessionId = optionalString(raw.sessionId);
    return sessionId === undefined ? undefined : { kind: kind, at: at, sessionId: sessionId };
  }
  return undefined;
}

/** Fold one task's declarations, oldest first, into its latest state. */
export function foldLedger(taskId: string, entries: LedgerEntry[]): DeclaredTask {
  const declared: DeclaredTask = { id: taskId, sessionIds: [], deliverables: [], updatedAt: new Date(0).toISOString() };
  const deliverablesById = new Map<string, Deliverable>();
  for (const entry of [...entries].sort((first, second) => Date.parse(first.at) - Date.parse(second.at))) {
    declared.updatedAt = entry.at;
    if (entry.kind === LedgerEntryKind.Task) declared.goal = entry.goal;
    if (entry.kind === LedgerEntryKind.Parent) declared.parentId = entry.parentId;
    if (entry.kind === LedgerEntryKind.Session && !declared.sessionIds.includes(entry.sessionId)) declared.sessionIds.push(entry.sessionId);
    if (entry.kind === LedgerEntryKind.Deliverable) {
      const id = deliverableIdOf(entry.deliverableKind, entry.title, entry.link);
      deliverablesById.set(id, {
        id: id,
        kind: entry.deliverableKind,
        title: entry.title,
        state: entry.state,
        ...(entry.link === undefined ? {} : { link: entry.link }),
        updatedAt: entry.at,
      });
    }
  }
  declared.deliverables = [...deliverablesById.values()];
  return declared;
}

/** Every task's ledger in `ledgerDir`, folded; an absent folder holds none. */
export function readDeclaredTasks(ledgerDir: string): DeclaredTask[] {
  let fileNames: string[];
  try {
    fileNames = readdirSync(ledgerDir).filter((fileName) => fileName.endsWith(LEDGER_FILE_EXTENSION));
  } catch {
    return [];
  }
  const declaredTasks: DeclaredTask[] = [];
  for (const fileName of fileNames) {
    const taskId = fileName.slice(0, -LEDGER_FILE_EXTENSION.length);
    if (!isDeclaredTaskId(taskId)) continue;
    let text: string;
    try {
      text = readFileSync(join(ledgerDir, fileName), "utf-8");
    } catch {
      continue;
    }
    const entries = text
      .split(/\r?\n/)
      .filter((line) => line.trim() !== "")
      .map(parseLedgerLine)
      .filter((entry): entry is LedgerEntry => entry !== undefined);
    if (entries.length > 0) declaredTasks.push(foldLedger(taskId, entries));
  }
  return declaredTasks;
}
