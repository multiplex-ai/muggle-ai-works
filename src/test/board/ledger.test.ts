import { appendFileSync, rmSync } from "fs";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { declareInLedger } from "../../board/service/ledger-service.js";
import { appendLedgerEntry, createDeclaredTaskId, deliverableIdOf, foldLedger, readDeclaredTasks } from "../../board/store/ledger-store.js";
import { BoardErrorCode, DeliverableKind, DeliverableState, LedgerEntryKind } from "../../board/types.js";
import { makeBoardHome, minutesAgo, TEST_NOW_MS } from "./board-fixtures.js";

const createdDirs: string[] = [];
afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function ledgerDir(): string {
  const { root, paths } = makeBoardHome();
  createdDirs.push(root);
  return paths.ledgerDir;
}

describe("ledger store", () => {
  it("folds a task's declarations to the latest of each, skipping unreadable lines", () => {
    const dir = ledgerDir();
    appendLedgerEntry(dir, "backfill", { kind: LedgerEntryKind.Task, at: minutesAgo(30), goal: "Backfill short IDs" });
    appendLedgerEntry(dir, "backfill", { kind: LedgerEntryKind.Deliverable, at: minutesAgo(20), deliverableKind: DeliverableKind.Milestone, title: "Backfill complete", state: DeliverableState.Pending });
    appendLedgerEntry(dir, "backfill", { kind: LedgerEntryKind.Deliverable, at: minutesAgo(5), deliverableKind: DeliverableKind.Milestone, title: "Backfill complete", state: DeliverableState.Done });
    appendLedgerEntry(dir, "backfill", { kind: LedgerEntryKind.Session, at: minutesAgo(5), sessionId: "s1" });
    appendLedgerEntry(dir, "backfill", { kind: LedgerEntryKind.Session, at: minutesAgo(4), sessionId: "s1" });
    appendLedgerEntry(dir, "backfill", { kind: LedgerEntryKind.Parent, at: minutesAgo(3), parentId: null });
    const lines = ["not json", "[]", JSON.stringify({ kind: "task", at: "not a time", goal: "x" }), JSON.stringify({ kind: "deliverable", at: minutesAgo(1), deliverableKind: "milestone", title: "x", state: "merged" }), JSON.stringify({ kind: "task", at: minutesAgo(1) }), JSON.stringify({ kind: "parent", at: minutesAgo(1), parentId: 3 }), JSON.stringify({ kind: "session", at: minutesAgo(1) }), JSON.stringify({ kind: "other", at: minutesAgo(1) }), ""];
    appendFileSync(join(dir, "backfill.jsonl"), lines.join("\n"));
    appendFileSync(join(dir, "Bad Name.jsonl"), JSON.stringify({ kind: "task", at: minutesAgo(1), goal: "ignored" }));
    const [declared] = readDeclaredTasks(dir);
    expect(declared).toMatchObject({ id: "backfill", goal: "Backfill short IDs", parentId: null, sessionIds: ["s1"], updatedAt: minutesAgo(3) });
    expect(declared.deliverables).toEqual([{ id: "milestone:backfill-complete", kind: DeliverableKind.Milestone, title: "Backfill complete", state: DeliverableState.Done, updatedAt: minutesAgo(5) }]);
    expect(readDeclaredTasks(join(dir, "absent"))).toEqual([]);
  });

  it("refuses a task id that cannot name a file, and keys a PR by its link", () => {
    expect(() => appendLedgerEntry(ledgerDir(), "../escape", { kind: LedgerEntryKind.Task, at: minutesAgo(1), goal: "x" })).toThrow(/task id/);
    expect(deliverableIdOf(DeliverableKind.PullRequest, "r#1", "https://github.com/o/r/pull/1")).toBe("pr:https://github.com/o/r/pull/1");
    expect(deliverableIdOf(DeliverableKind.Spec, "  The Design! ", undefined)).toBe("spec:the-design");
    expect(createDeclaredTaskId()).toMatch(/^t-[0-9a-f]{8}$/);
    expect(foldLedger("empty", []).deliverables).toEqual([]);
  });
});

describe("declareInLedger", () => {
  const now = new Date(TEST_NOW_MS);

  it("declares a task with its parent and first session, then its deliverables", () => {
    const dir = ledgerDir();
    const created = declareInLedger(dir, { kind: LedgerEntryKind.Task, goal: "Rotate keys", taskId: "rotate-keys", parentId: "claude:s0", sessionId: "s1" }, now);
    expect(created).toEqual({ taskId: "rotate-keys" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Deliverable, taskId: "rotate-keys", deliverableKind: DeliverableKind.Milestone, title: "Keys rotated", state: "done" }, now)).toEqual({ taskId: "rotate-keys" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Deliverable, taskId: "rotate-keys", deliverableKind: DeliverableKind.PullRequest, state: "open", link: "https://github.com/o/r/pull/9" }, now)).toEqual({ taskId: "rotate-keys" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Session, taskId: "rotate-keys", sessionId: "s2" }, now)).toEqual({ taskId: "rotate-keys" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Parent, taskId: "rotate-keys", parentId: null }, now)).toEqual({ taskId: "rotate-keys" });
    const [declared] = readDeclaredTasks(dir);
    expect(declared).toMatchObject({ goal: "Rotate keys", parentId: null, sessionIds: ["s1", "s2"] });
    expect(declared.deliverables.map((deliverable) => deliverable.title).sort()).toEqual(["Keys rotated", "r#9"]);
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Task, goal: "Generated id" }, now).taskId).toMatch(/^t-/);
  });

  it("refuses what it cannot record, writing nothing", () => {
    const dir = ledgerDir();
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Task, goal: " " }, now).error).toEqual({ code: BoardErrorCode.FieldMissing, facts: { field: "goal" } });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Task, goal: "x", taskId: "Bad Id" }, now).error).toEqual({ code: BoardErrorCode.TaskIdInvalid, facts: { taskId: "Bad Id" } });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Session, sessionId: "s" }, now).error?.facts).toEqual({ field: "task" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Session, taskId: "t" }, now).error?.facts).toEqual({ field: "session" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Parent, taskId: "t" }, now).error?.facts).toEqual({ field: "parent" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Deliverable, taskId: "t", state: "done" }, now).error?.facts).toEqual({ field: "deliverableKind" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Deliverable, taskId: "t", deliverableKind: DeliverableKind.Milestone, title: "x", state: "merged" }, now).error).toEqual({ code: BoardErrorCode.DeliverableStateInvalid, facts: { deliverableKind: DeliverableKind.Milestone, allowed: "pending, done, failed" } });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Deliverable, taskId: "t", deliverableKind: DeliverableKind.PullRequest, state: "open" }, now).error?.facts).toEqual({ field: "url" });
    expect(declareInLedger(dir, { kind: LedgerEntryKind.Deliverable, taskId: "t", deliverableKind: DeliverableKind.Spec, state: "drafting" }, now).error?.facts).toEqual({ field: "title" });
    expect(readDeclaredTasks(dir)).toEqual([]);
  });
});
