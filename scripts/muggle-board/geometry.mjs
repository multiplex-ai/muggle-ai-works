// Where things sit on the free-form canvases: bucket areas and the sticky notes in them, and graph nodes.

/** Bucket-area and sticky-note sizes, in canvas pixels. */
export const ZONE = { width: 340, minHeight: 290, gap: 16, margin: 16, headerHeight: 62, noteWidth: 148, noteHeight: 70, cellWidth: 160, cellHeight: 80, columns: 2 };

/** Graph node size and the spacing of the tidy layout. */
export const NODE = { width: 168, height: 62, columnGap: 200, rowGap: 120, maxRowWidth: 900 };

/** Zoom bounds of the graph. */
export const ZOOM = { min: 0.4, max: 2, step: 1.2 };

/**
 * Each bucket's area on the canvas, two to a row; an area grows to fit its
 * notes, and each row is as tall as its tallest area.
 *
 * Output shape: `[{ bucketId: "now", x: 16, y: 16, width: 340, height: 290 }]`
 */
export function zoneRects(buckets, noteCountOf) {
  const heights = buckets.map((bucket) => Math.max(ZONE.minHeight, ZONE.headerHeight + Math.ceil(noteCountOf(bucket.id) / 2) * ZONE.cellHeight + 12));
  const rects = [];
  let rowTop = ZONE.margin;
  for (let index = 0; index < buckets.length; index += ZONE.columns) {
    const rowHeight = Math.max(...heights.slice(index, index + ZONE.columns));
    for (let column = 0; column < ZONE.columns && index + column < buckets.length; column++) {
      rects.push({ bucketId: buckets[index + column].id, x: ZONE.margin + column * (ZONE.width + ZONE.gap), y: rowTop, width: ZONE.width, height: rowHeight });
    }
    rowTop += rowHeight + ZONE.gap;
  }
  return rects;
}

/** A saved note position kept inside its area. */
export function clampToZone(placement, rect) {
  return {
    x: Math.min(Math.max(0, placement.x), rect.width - ZONE.noteWidth),
    y: Math.min(Math.max(ZONE.headerHeight, placement.y), rect.height - ZONE.noteHeight),
  };
}

/**
 * Where each task's note sits inside its bucket's area, relative to the area:
 * where the user left it when saved, else the first free cell of the area's grid.
 */
export function notePlacements(tasks, savedPlacements, rectOf) {
  const placements = {};
  const byBucket = new Map();
  for (const task of tasks) byBucket.set(task.bucketId, [...(byBucket.get(task.bucketId) ?? []), task]);
  for (const [bucketId, bucketTasks] of byBucket) {
    const rect = rectOf(bucketId);
    if (rect === undefined) continue;
    const taken = [];
    for (const task of bucketTasks) {
      const saved = savedPlacements[task.id];
      if (saved !== undefined) {
        placements[task.id] = clampToZone(saved, rect);
        taken.push(placements[task.id]);
      }
    }
    let cell = 0;
    for (const task of bucketTasks) {
      if (placements[task.id] !== undefined) continue;
      for (;;) {
        const candidate = { x: 12 + (cell % ZONE.columns) * ZONE.cellWidth, y: ZONE.headerHeight + Math.floor(cell / ZONE.columns) * ZONE.cellHeight };
        cell += 1;
        if (!taken.some((other) => Math.abs(other.x - candidate.x) < 40 && Math.abs(other.y - candidate.y) < 30)) {
          placements[task.id] = candidate;
          taken.push(candidate);
          break;
        }
      }
    }
  }
  return placements;
}

/** The area a point on the canvas falls in, if any. */
export function zoneAt(rects, point) {
  return rects.find((rect) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height);
}

/**
 * A tidy tree layout: each root's sub-tasks below it, roots side by side and
 * wrapped into rows. A saved position overrides the layout for its node.
 */
export function graphPlacements(tasks, savedPlacements) {
  const shownIds = new Set(tasks.map((task) => task.id));
  const childrenOf = (task) => task.childIds.filter((childId) => shownIds.has(childId)).map((childId) => tasks.find((candidate) => candidate.id === childId));
  const placements = {};
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;
  const placed = new Set();
  for (const root of tasks.filter((task) => task.parentId === undefined || !shownIds.has(task.parentId))) {
    const local = {};
    let leafCount = 0;
    let deepest = 0;
    const place = (task, depth) => {
      if (placed.has(task.id)) return;
      placed.add(task.id);
      deepest = Math.max(deepest, depth);
      const children = childrenOf(task);
      if (children.length === 0) {
        local[task.id] = { x: leafCount * NODE.columnGap, y: depth * NODE.rowGap };
        leafCount += 1;
        return;
      }
      for (const child of children) place(child, depth + 1);
      const childXs = children.map((child) => local[child.id]?.x).filter((x) => x !== undefined);
      local[task.id] = { x: childXs.length === 0 ? leafCount * NODE.columnGap : (Math.min(...childXs) + Math.max(...childXs)) / 2, y: depth * NODE.rowGap };
      if (childXs.length === 0) leafCount += 1;
    };
    place(root, 0);
    const width = Math.max(1, leafCount) * NODE.columnGap;
    if (cursorX > 0 && cursorX + width > NODE.maxRowWidth) {
      cursorX = 0;
      cursorY += rowHeight;
      rowHeight = 0;
    }
    for (const [taskId, point] of Object.entries(local)) placements[taskId] = { x: point.x + cursorX, y: point.y + cursorY };
    cursorX += width + 20;
    rowHeight = Math.max(rowHeight, (deepest + 1) * NODE.rowGap + 20);
  }
  for (const [taskId, saved] of Object.entries(savedPlacements)) if (placements[taskId] !== undefined) placements[taskId] = saved;
  return placements;
}

/** The view that fits every node into a `width` × `height` canvas. */
export function fitView(placements, width, height) {
  const points = Object.values(placements);
  if (points.length === 0) return { x: 0, y: 0, k: 1 };
  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x)) + NODE.width;
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y)) + NODE.height + 20;
  const k = Math.min(1, Math.max(ZOOM.min, Math.min((width - 48) / (maxX - minX), (height - 110) / (maxY - minY))));
  return { k: k, x: (width - (maxX - minX) * k) / 2 - k * minX - 24, y: 48 - k * minY - 36 };
}
