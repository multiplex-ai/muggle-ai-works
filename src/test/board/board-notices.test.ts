import { describe, expect, it } from "vitest";
import { BOARD_VOCABULARY } from "../../board/constants.js";
import { noticesBetween } from "../../board/model/board-notices.js";
import { BoardMode, DeliverableKind, DeliverableState, NotificationBehavior, TaskStatus, type BoardSnapshot, type BoardTask, type Bucket } from "../../board/types.js";
import { minutesAgo, testDeliverable } from "./board-fixtures.js";

const BUCKETS: Bucket[] = [
  { id: "follow", name: "Follow", color: "#d9542b", behavior: NotificationBehavior.CloselyFollow, isUnsorted: false },
  { id: "key", name: "Key", color: "#2b6fd9", behavior: NotificationBehavior.KeyMilestones, isUnsorted: true },
  { id: "full", name: "Full", color: "#2f9460", behavior: NotificationBehavior.FullyCompleted, isUnsorted: false },
];

function task(id: string, fields: Partial<BoardTask>): BoardTask {
  return {
    id: id,
    goal: `goal ${id}`,
    status: TaskStatus.Working,
    childIds: [],
    bucketId: "key",
    accountIds: [],
    sessions: [],
    deliverables: [],
    updatedAt: minutesAgo(1),
    hasSubTaskNeedingYou: false,
    isArchived: false,
    ...fields,
  };
}

function snapshot(tasks: BoardTask[]): BoardSnapshot {
  return { revision: "r", generatedAt: minutesAgo(0), mode: BoardMode.Live, tasks: tasks, buckets: BUCKETS, accounts: [], positions: { graph: {}, buckets: {} }, vocabulary: BOARD_VOCABULARY };
}

const openPr = testDeliverable(DeliverableKind.PullRequest, DeliverableState.Open, "r#1");
const passingPr = { ...openPr, state: DeliverableState.E2ePassing };
const mergedPr = { ...openPr, state: DeliverableState.Merged };

describe("noticesBetween", () => {
  it("tells a closely followed task's every deliverable and status change", () => {
    const before = snapshot([task("a", { bucketId: "follow", deliverables: [openPr] })]);
    const after = snapshot([task("a", { bucketId: "follow", deliverables: [passingPr], status: TaskStatus.Waiting })]);
    expect(noticesBetween(before, after).map((notice) => notice.detail)).toEqual(["r#1: E2E passing", "Now waiting"]);
  });

  it("tells a key-milestone task only a completion, a failure, or that it needs the user", () => {
    const before = snapshot([task("a", { deliverables: [openPr] }), task("b", {})]);
    expect(noticesBetween(before, snapshot([task("a", { deliverables: [passingPr] }), task("b", { status: TaskStatus.Waiting })]))).toEqual([]);
    const after = snapshot([task("a", { deliverables: [mergedPr] }), task("b", { status: TaskStatus.NeedsYou })]);
    expect(noticesBetween(before, after)).toEqual([
      { taskId: "a", bucketId: "key", title: "goal a", detail: "r#1: merged" },
      { taskId: "b", bucketId: "key", title: "goal b", detail: "Now needs you" },
    ]);
  });

  it("tells a fully-completed task only once it and every sub-task are done", () => {
    const before = snapshot([task("p", { bucketId: "full", childIds: ["c"], status: TaskStatus.Done }), task("c", { bucketId: "full", status: TaskStatus.Working })]);
    const after = snapshot([task("p", { bucketId: "full", childIds: ["c"], status: TaskStatus.Done }), task("c", { bucketId: "full", status: TaskStatus.Done })]);
    const notices = noticesBetween(before, after);
    expect(notices.map((notice) => notice.taskId).sort()).toEqual(["c", "p"]);
    expect(noticesBetween(after, after)).toEqual([]);
  });

  it("says nothing about a task that is new, or filed under a bucket that is gone", () => {
    expect(noticesBetween(snapshot([]), snapshot([task("a", { status: TaskStatus.NeedsYou })]))).toEqual([]);
    expect(noticesBetween(snapshot([task("a", { bucketId: "gone" })]), snapshot([task("a", { bucketId: "gone", status: TaskStatus.NeedsYou })]))).toEqual([]);
  });
});
