import { existsSync, rmSync } from "fs";
import { afterEach, describe, expect, it } from "vitest";
import { UNSORTED_BUCKET_ID } from "../../board/constants.js";
import { createBucket, deleteBucket, linkParent, moveTaskToBucket, placeTask, updateBucket } from "../../board/model/layout-operations.js";
import { emptyLayout, readLayout, sanitizeLayout, writeLayout } from "../../board/store/layout-store.js";
import { BoardErrorCode, NotificationBehavior, PlacedComponent, type BoardLayout } from "../../board/types.js";
import { makeBoardHome } from "./board-fixtures.js";

const createdDirs: string[] = [];
afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function layoutWithBucket(): BoardLayout {
  const created = createBucket(emptyLayout(), "now", { name: " Now ", color: "#D9542B", behavior: NotificationBehavior.CloselyFollow });
  if (created.layout === undefined) throw new Error(created.error.code);
  return created.layout;
}

describe("layout store", () => {
  it("reads an absent or unreadable file as an empty layout, and round-trips a written one", () => {
    const { root, paths } = makeBoardHome();
    createdDirs.push(root);
    expect(readLayout(paths.layoutFile)).toEqual(emptyLayout());
    const layout = layoutWithBucket();
    writeLayout(paths.layoutFile, layout);
    expect(existsSync(paths.layoutFile)).toBe(true);
    expect(readLayout(paths.layoutFile)).toEqual(layout);
  });

  it("keeps only well-formed buckets, always leads with the unsorted area, and drops filings to missing buckets", () => {
    const sanitized = sanitizeLayout({
      buckets: [
        { id: "now", name: "Now", color: "#d9542b", behavior: "closely-follow" },
        { id: "now", name: "Duplicate", color: "#d9542b", behavior: "closely-follow" },
        { id: "bad", name: "Bad", color: "red", behavior: "closely-follow" },
      ],
      taskBuckets: { a: "now", b: "bad", c: UNSORTED_BUCKET_ID, d: 7 },
      positions: { graph: { a: { x: 1, y: 2 }, b: { x: "1" } }, buckets: "nope" },
      parentLinks: { a: "b", b: null, c: "c", d: 4 },
    });
    expect(sanitized.buckets.map((bucket) => bucket.id)).toEqual([UNSORTED_BUCKET_ID, "now"]);
    expect(sanitized.taskBuckets).toEqual({ a: "now" });
    expect(sanitized.positions).toEqual({ graph: { a: { x: 1, y: 2 } }, buckets: {} });
    expect(sanitized.parentLinks).toEqual({ a: "b", b: null });
    expect(sanitizeLayout("garbage")).toEqual(emptyLayout());
  });
});

describe("layout operations", () => {
  it("creates, edits and deletes buckets, refusing bad names, colors, duplicates and the unsorted area", () => {
    const layout = layoutWithBucket();
    expect(layout.buckets[1]).toEqual({ id: "now", name: "Now", color: "#d9542b", behavior: NotificationBehavior.CloselyFollow, isUnsorted: false });
    expect(createBucket(layout, "now", { name: "x", color: "#000000", behavior: NotificationBehavior.KeyMilestones }).error?.code).toBe(BoardErrorCode.BucketExists);
    expect(createBucket(layout, "n2", { name: " ", color: "#000000", behavior: NotificationBehavior.KeyMilestones }).error?.code).toBe(BoardErrorCode.NameMissing);
    expect(createBucket(layout, "n2", { name: "x".repeat(61), color: "#000000", behavior: NotificationBehavior.KeyMilestones }).error).toEqual({ code: BoardErrorCode.NameTooLong, facts: { maxLength: 60 } });
    expect(createBucket(layout, "n2", { name: "ok", color: "blue", behavior: NotificationBehavior.KeyMilestones }).error).toEqual({ code: BoardErrorCode.ColorInvalid, facts: { color: "blue" } });
    const edited = updateBucket(layout, "now", { name: "Today", behavior: NotificationBehavior.FullyCompleted }).layout;
    expect(edited?.buckets[1]).toMatchObject({ name: "Today", color: "#d9542b", behavior: NotificationBehavior.FullyCompleted });
    expect(updateBucket(layout, UNSORTED_BUCKET_ID, { color: "#123456" }).layout?.buckets[0].color).toBe("#123456");
    expect(updateBucket(layout, "missing", {}).error).toEqual({ code: BoardErrorCode.BucketNotFound, facts: { bucketId: "missing" } });
    expect(updateBucket(layout, "now", { color: "nope" }).error?.code).toBe(BoardErrorCode.ColorInvalid);
    expect(deleteBucket(layout, UNSORTED_BUCKET_ID).error?.code).toBe(BoardErrorCode.UnsortedNotDeletable);
    expect(deleteBucket(layout, "missing").error?.code).toBe(BoardErrorCode.BucketNotFound);
  });

  it("moves a task between buckets with or without a position, and deleting a bucket returns its tasks to Unsorted", () => {
    let layout = layoutWithBucket();
    layout = moveTaskToBucket(layout, "t1", "now", { x: 10, y: 80 }).layout as BoardLayout;
    layout = moveTaskToBucket(layout, "t2", "now", undefined).layout as BoardLayout;
    expect(layout.taskBuckets).toEqual({ t1: "now", t2: "now" });
    expect(layout.positions.buckets).toEqual({ t1: { x: 10, y: 80 } });
    expect(moveTaskToBucket(layout, "t1", "missing", undefined).error?.code).toBe(BoardErrorCode.BucketNotFound);
    const back = moveTaskToBucket(layout, "t2", UNSORTED_BUCKET_ID, undefined).layout as BoardLayout;
    expect(back.taskBuckets).toEqual({ t1: "now" });
    const deleted = deleteBucket(layout, "now").layout as BoardLayout;
    expect(deleted.taskBuckets).toEqual({});
    expect(deleted.positions.buckets).toEqual({});
    expect(deleted.buckets.map((bucket) => bucket.id)).toEqual([UNSORTED_BUCKET_ID]);
  });

  it("remembers positions per component and links or unlinks a parent", () => {
    const placed = placeTask(emptyLayout(), PlacedComponent.Graph, "t1", { x: 5, y: 6 }).layout as BoardLayout;
    expect(placed.positions).toEqual({ graph: { t1: { x: 5, y: 6 } }, buckets: {} });
    expect(placeTask(emptyLayout(), PlacedComponent.Graph, "t1", { x: Number.NaN, y: 0 }).error?.code).toBe(BoardErrorCode.PositionInvalid);
    expect((linkParent(emptyLayout(), "t1", null).layout as BoardLayout).parentLinks).toEqual({ t1: null });
    expect(linkParent(emptyLayout(), "t1", "t1").error).toEqual({ code: BoardErrorCode.OwnParent, facts: { taskId: "t1" } });
  });
});
