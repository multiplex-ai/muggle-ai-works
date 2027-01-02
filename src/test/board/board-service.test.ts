import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { MIN_REFRESH_INTERVAL_MS, UNSORTED_BUCKET_ID } from "../../board/constants.js";
import { FIXTURE_SESSION_IDS, FIXTURE_STEPS } from "../../board/fixture/constants.js";
import { boardFixtureDirOf, boardFixturePathsOf, seedBoardFixture } from "../../board/fixture/fixture-home.js";
import { createBoardService } from "../../board/service/board-service.js";
import { BoardErrorCode, BoardMode, DeliverableState, NotificationBehavior, PlacedComponent, TaskStatus, type BoardService, type BoardSnapshot } from "../../board/types.js";

const createdDirs: string[] = [];
afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureBoard(): { service: BoardService; advanceClock: (ms: number) => void; advance: () => ReturnType<ReturnType<typeof seedBoardFixture>["advance"]> } {
  const fixtureDir = boardFixtureDirOf(mkdtempSync(join(tmpdir(), "board-service-")));
  createdDirs.push(fixtureDir);
  let nowMs = Date.now();
  const fixture = seedBoardFixture(fixtureDir, () => nowMs);
  const service = createBoardService({ paths: boardFixturePathsOf(fixtureDir), mode: BoardMode.Fixture, now: () => nowMs });
  return { service: service, advanceClock: (ms) => (nowMs += ms), advance: fixture.advance };
}

function snapshotOf(service: BoardService, since?: string): BoardSnapshot {
  const refresh = service.refresh(since);
  if (refresh.snapshot === undefined) throw new Error("expected a snapshot");
  return refresh.snapshot;
}

describe("board service over the fixture home", () => {
  it("assembles every source into tasks with the design's statuses and links", () => {
    const { service } = fixtureBoard();
    const snapshot = snapshotOf(service);
    const byId = new Map(snapshot.tasks.map((task) => [task.id, task]));
    expect(snapshot.mode).toBe(BoardMode.Fixture);
    expect(byId.get("slot:fixture-gmail-grant")).toMatchObject({ status: TaskStatus.NeedsYou, parentId: `claude:${FIXTURE_SESSION_IDS.gmail}`, bucketId: "b-now" });
    expect(byId.get("slot:fixture-installer-signing")?.status).toBe(TaskStatus.NeedsYou);
    expect(byId.get(`claude:${FIXTURE_SESSION_IDS.release}`)).toMatchObject({ status: TaskStatus.NeedsYou, hasSubTaskNeedingYou: true });
    expect(byId.get("slot:fixture-csv-export")).toMatchObject({ status: TaskStatus.Waiting, parentId: `claude:${FIXTURE_SESSION_IDS.csv}` });
    expect(byId.get("slot:fixture-csv-export")?.deliverables.map((deliverable) => deliverable.state)).toEqual([DeliverableState.Approved, DeliverableState.Merged, DeliverableState.E2ePassing]);
    expect(byId.get("task:newsletter")).toMatchObject({ status: TaskStatus.Working, accountIds: ["user-openai-0003-cccc"] });
    expect(byId.get("task:oauth-client")).toMatchObject({ status: TaskStatus.Waiting, parentId: `claude:${FIXTURE_SESSION_IDS.gmail}`, bucketId: UNSORTED_BUCKET_ID });
    expect(byId.get("task:rotate-keys")?.status).toBe(TaskStatus.Stale);
    expect(byId.get("slot:fixture-backfill")?.status).toBe(TaskStatus.Done);
    expect(snapshot.tasks[0].status).toBe(TaskStatus.NeedsYou);
    expect(snapshot.accounts.map((account) => account.label)).toContain("Claude · work@example.com");
  });

  it("answers unchanged for the current revision, caches between reads, and notifies per bucket as the fixture advances", () => {
    const { service, advance, advanceClock } = fixtureBoard();
    const first = snapshotOf(service);
    expect(service.refresh(first.revision)).toEqual({ isUnchanged: true, notices: [] });
    expect(advance().description).toBe(FIXTURE_STEPS[0].description);
    expect(service.refresh(first.revision).isUnchanged).toBe(true);
    advanceClock(MIN_REFRESH_INTERVAL_MS);
    const merged = service.refresh(first.revision);
    expect(merged.notices).toEqual([expect.objectContaining({ taskId: "slot:fixture-csv-export", bucketId: "b-ship", detail: "muggle-ai-works#1201: merged" })]);
    const mergedRevision = merged.snapshot?.revision;
    advance();
    advance();
    advanceClock(MIN_REFRESH_INTERVAL_MS);
    const later = service.refresh(mergedRevision);
    expect(later.notices.map((notice) => notice.detail)).toEqual(["Google OAuth client set: done"]);
    const laterRevision = later.snapshot?.revision;
    advance();
    advanceClock(MIN_REFRESH_INTERVAL_MS);
    const completed = service.refresh(laterRevision);
    expect(completed.notices).toEqual([expect.objectContaining({ taskId: `claude:${FIXTURE_SESSION_IDS.backfill}`, detail: "The task and all its sub-tasks are done" })]);
    expect(advance()).toMatchObject({ isDone: false, remainingSteps: 0 });
    expect(service.refresh("unknown-revision").notices).toEqual([]);
  });

  it("organizes the board: buckets, moves, positions and links, refusing a cycle", () => {
    const { service } = fixtureBoard();
    const created = service.createBucket({ name: "Later" });
    expect(created).toMatchObject({ isDone: true });
    const bucketId = created.bucketId as string;
    expect(service.updateBucket(bucketId, { behavior: NotificationBehavior.FullyCompleted, color: "#123456" })).toEqual({ isDone: true });
    expect(service.moveTask("task:rotate-keys", bucketId, { x: 20, y: 90 })).toEqual({ isDone: true });
    expect(service.placeTask(PlacedComponent.Graph, "task:rotate-keys", { x: 300, y: 40 })).toEqual({ isDone: true });
    expect(service.linkParent("task:rotate-keys", "task:newsletter")).toEqual({ isDone: true });
    let snapshot = snapshotOf(service);
    const rotate = snapshot.tasks.find((task) => task.id === "task:rotate-keys");
    expect(rotate).toMatchObject({ bucketId: bucketId, parentId: "task:newsletter" });
    expect(snapshot.positions).toMatchObject({ graph: { "task:rotate-keys": { x: 300, y: 40 } }, buckets: { "task:rotate-keys": { x: 20, y: 90 } } });
    expect(snapshot.buckets.find((bucket) => bucket.id === bucketId)).toMatchObject({ name: "Later", color: "#123456", behavior: NotificationBehavior.FullyCompleted });
    expect(service.linkParent("task:newsletter", "task:rotate-keys").error).toEqual({ code: BoardErrorCode.LinkCycle, facts: { taskId: "task:newsletter", parentId: "task:rotate-keys" } });
    expect(service.linkParent("task:absent", null).error).toEqual({ code: BoardErrorCode.TaskNotFound, facts: { taskId: "task:absent" } });
    expect(service.linkParent("task:rotate-keys", "task:absent").error?.code).toBe(BoardErrorCode.TaskNotFound);
    expect(service.linkParent("task:rotate-keys", null)).toEqual({ isDone: true });
    expect(service.createBucket({ name: " " })).toMatchObject({ isDone: false });
    expect(service.deleteBucket(bucketId)).toEqual({ isDone: true });
    snapshot = snapshotOf(service);
    expect(snapshot.tasks.find((task) => task.id === "task:rotate-keys")).toMatchObject({ bucketId: UNSORTED_BUCKET_ID });
    expect(snapshot.tasks.find((task) => task.id === "task:rotate-keys")?.parentId).toBeUndefined();
  });
});
