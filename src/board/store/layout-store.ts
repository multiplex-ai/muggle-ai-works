import { mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { dirname } from "path";
import { enumValueOf, optionalString } from "../../watch/field-parsers.js";
import { BUCKET_COLOR_PATTERN, MAX_BUCKET_NAME_LENGTH, UNSORTED_BUCKET, UNSORTED_BUCKET_ID } from "../constants.js";
import { NotificationBehavior, PlacedComponent, type BoardLayout, type Bucket, type Placement } from "../types.js";

/** A layout with only the unsorted area and nothing placed. */
export function emptyLayout(): BoardLayout {
  return {
    buckets: [{ ...UNSORTED_BUCKET }],
    taskBuckets: {},
    positions: { [PlacedComponent.Graph]: {}, [PlacedComponent.Buckets]: {} },
    parentLinks: {},
  };
}

function recordOf(candidate: unknown): Record<string, unknown> {
  return typeof candidate === "object" && candidate !== null && !Array.isArray(candidate) ? (candidate as Record<string, unknown>) : {};
}

function bucketOf(candidate: unknown): Bucket | undefined {
  const raw = recordOf(candidate);
  const id = optionalString(raw.id);
  const name = optionalString(raw.name);
  const color = optionalString(raw.color)?.toLowerCase();
  const behavior = enumValueOf(NotificationBehavior, raw.behavior);
  if (id === undefined || name === undefined || color === undefined || !BUCKET_COLOR_PATTERN.test(color) || behavior === undefined) return undefined;
  return { id: id, name: name.slice(0, MAX_BUCKET_NAME_LENGTH), color: color, behavior: behavior, isUnsorted: id === UNSORTED_BUCKET_ID };
}

function placementOf(candidate: unknown): Placement | undefined {
  const raw = recordOf(candidate);
  return typeof raw.x === "number" && typeof raw.y === "number" && Number.isFinite(raw.x) && Number.isFinite(raw.y) ? { x: raw.x, y: raw.y } : undefined;
}

function placementsOf(candidate: unknown): Record<string, Placement> {
  const placements: Record<string, Placement> = {};
  for (const [taskId, value] of Object.entries(recordOf(candidate))) {
    const placement = placementOf(value);
    if (placement !== undefined) placements[taskId] = placement;
  }
  return placements;
}

/**
 * Check a parsed layout field by field: an unreadable bucket is dropped, the
 * unsorted area always exists and comes first, and a task filed under a
 * missing bucket falls back to the unsorted area.
 */
export function sanitizeLayout(candidate: unknown): BoardLayout {
  const raw = recordOf(candidate);
  const parsedBuckets = (Array.isArray(raw.buckets) ? raw.buckets : []).map(bucketOf).filter((bucket): bucket is Bucket => bucket !== undefined);
  const uniqueBuckets = parsedBuckets.filter((bucket, index) => parsedBuckets.findIndex((other) => other.id === bucket.id) === index);
  const unsorted = uniqueBuckets.find((bucket) => bucket.isUnsorted) ?? { ...UNSORTED_BUCKET };
  const buckets = [unsorted, ...uniqueBuckets.filter((bucket) => !bucket.isUnsorted)];
  const bucketIds = new Set(buckets.map((bucket) => bucket.id));
  const taskBuckets: Record<string, string> = {};
  for (const [taskId, bucketId] of Object.entries(recordOf(raw.taskBuckets))) {
    if (typeof bucketId === "string" && bucketIds.has(bucketId) && bucketId !== UNSORTED_BUCKET_ID) taskBuckets[taskId] = bucketId;
  }
  const rawPositions = recordOf(raw.positions);
  const parentLinks: Record<string, string | null> = {};
  for (const [taskId, parentId] of Object.entries(recordOf(raw.parentLinks))) {
    if (parentId === null || (typeof parentId === "string" && parentId !== taskId)) parentLinks[taskId] = parentId;
  }
  return {
    buckets: buckets,
    taskBuckets: taskBuckets,
    positions: { [PlacedComponent.Graph]: placementsOf(rawPositions.graph), [PlacedComponent.Buckets]: placementsOf(rawPositions.buckets) },
    parentLinks: parentLinks,
  };
}

/** The user's layout, or an empty one when the file is absent or unreadable. */
export function readLayout(layoutFile: string): BoardLayout {
  try {
    return sanitizeLayout(JSON.parse(readFileSync(layoutFile, "utf-8")) as unknown);
  } catch {
    return emptyLayout();
  }
}

/** Write the layout whole, through a temp file, so a reader never sees half of it. */
export function writeLayout(layoutFile: string, layout: BoardLayout): void {
  mkdirSync(dirname(layoutFile), { recursive: true });
  const tempFile = `${layoutFile}.${process.pid}.tmp`;
  writeFileSync(tempFile, `${JSON.stringify(layout, null, 2)}\n`, "utf-8");
  renameSync(tempFile, layoutFile);
}
