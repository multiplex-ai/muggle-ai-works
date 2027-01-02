import { BUCKET_COLOR_PATTERN, MAX_BUCKET_NAME_LENGTH, UNSORTED_BUCKET_ID } from "../constants.js";
import { PlacedComponent, type BoardLayout, type BucketDraft, type BucketEdit, type LayoutChange, type Placement } from "../types.js";

function refused(error: string): LayoutChange {
  return { error: error };
}

function nameProblemOf(name: string): string | undefined {
  const trimmed = name.trim();
  if (trimmed === "") return "a bucket needs a name";
  return trimmed.length > MAX_BUCKET_NAME_LENGTH ? `a bucket name is at most ${MAX_BUCKET_NAME_LENGTH} characters` : undefined;
}

function colorProblemOf(color: string): string | undefined {
  return BUCKET_COLOR_PATTERN.test(color.toLowerCase()) ? undefined : "a bucket color is #rrggbb";
}

/** Add a bucket after the others. */
export function createBucket(layout: BoardLayout, bucketId: string, draft: BucketDraft): LayoutChange {
  const problem = nameProblemOf(draft.name) ?? colorProblemOf(draft.color);
  if (problem !== undefined) return refused(problem);
  if (layout.buckets.some((bucket) => bucket.id === bucketId)) return refused(`bucket ${bucketId} exists already`);
  return {
    layout: {
      ...layout,
      buckets: [...layout.buckets, { id: bucketId, name: draft.name.trim(), color: draft.color.toLowerCase(), behavior: draft.behavior, isUnsorted: false }],
    },
  };
}

/** Rename, recolor or change the notification behavior of one bucket, the unsorted area included. */
export function updateBucket(layout: BoardLayout, bucketId: string, edit: BucketEdit): LayoutChange {
  const existing = layout.buckets.find((bucket) => bucket.id === bucketId);
  if (existing === undefined) return refused(`no bucket ${bucketId}`);
  const problem = (edit.name === undefined ? undefined : nameProblemOf(edit.name)) ?? (edit.color === undefined ? undefined : colorProblemOf(edit.color));
  if (problem !== undefined) return refused(problem);
  const updated = {
    ...existing,
    name: edit.name === undefined ? existing.name : edit.name.trim(),
    color: edit.color === undefined ? existing.color : edit.color.toLowerCase(),
    behavior: edit.behavior ?? existing.behavior,
  };
  return { layout: { ...layout, buckets: layout.buckets.map((bucket) => (bucket.id === bucketId ? updated : bucket)) } };
}

/** Delete a bucket; its tasks go back to the unsorted area without a position there. The unsorted area cannot be deleted. */
export function deleteBucket(layout: BoardLayout, bucketId: string): LayoutChange {
  if (bucketId === UNSORTED_BUCKET_ID) return refused("the unsorted area cannot be deleted");
  if (!layout.buckets.some((bucket) => bucket.id === bucketId)) return refused(`no bucket ${bucketId}`);
  const movedTaskIds = Object.entries(layout.taskBuckets)
    .filter(([, filedBucketId]) => filedBucketId === bucketId)
    .map(([taskId]) => taskId);
  const taskBuckets = Object.fromEntries(Object.entries(layout.taskBuckets).filter(([, filedBucketId]) => filedBucketId !== bucketId));
  const bucketPositions = Object.fromEntries(Object.entries(layout.positions.buckets).filter(([taskId]) => !movedTaskIds.includes(taskId)));
  return {
    layout: {
      ...layout,
      buckets: layout.buckets.filter((bucket) => bucket.id !== bucketId),
      taskBuckets: taskBuckets,
      positions: { ...layout.positions, [PlacedComponent.Buckets]: bucketPositions },
    },
  };
}

/** File a task under a bucket, at `placement` inside it when given; without one it takes the first free slot there. */
export function moveTaskToBucket(layout: BoardLayout, taskId: string, bucketId: string, placement: Placement | undefined): LayoutChange {
  if (!layout.buckets.some((bucket) => bucket.id === bucketId)) return refused(`no bucket ${bucketId}`);
  const taskBuckets = { ...layout.taskBuckets };
  if (bucketId === UNSORTED_BUCKET_ID) delete taskBuckets[taskId];
  else taskBuckets[taskId] = bucketId;
  const bucketPositions = { ...layout.positions.buckets };
  if (placement === undefined) delete bucketPositions[taskId];
  else bucketPositions[taskId] = placement;
  return { layout: { ...layout, taskBuckets: taskBuckets, positions: { ...layout.positions, [PlacedComponent.Buckets]: bucketPositions } } };
}

/** Remember where the user left a task's card in one component. */
export function placeTask(layout: BoardLayout, component: PlacedComponent, taskId: string, placement: Placement): LayoutChange {
  if (!Number.isFinite(placement.x) || !Number.isFinite(placement.y)) return refused("a position is two finite numbers");
  return { layout: { ...layout, positions: { ...layout.positions, [component]: { ...layout.positions[component], [taskId]: placement } } } };
}

/** Link a task under a parent, or with null unlink it from whatever parent a source gave it. */
export function linkParent(layout: BoardLayout, taskId: string, parentId: string | null): LayoutChange {
  if (parentId === taskId) return refused("a task cannot be its own parent");
  return { layout: { ...layout, parentLinks: { ...layout.parentLinks, [taskId]: parentId } } };
}
