import { createHash, randomBytes } from "crypto";
import { boardError } from "../board-error.js";
import { BOARD_VOCABULARY, MIN_REFRESH_INTERVAL_MS, NEW_BUCKET_BEHAVIOR, NEW_BUCKET_COLORS, NEW_BUCKET_ID_PREFIX, SNAPSHOT_HISTORY_LIMIT } from "../constants.js";
import { assembleTasks } from "../model/assemble-board.js";
import { noticesBetween } from "../model/board-notices.js";
import * as layoutOperations from "../model/layout-operations.js";
import { accountsOf, readClaudeAccountEmails } from "../sources/accounts-source.js";
import { readClaudeJobSessions } from "../sources/claude-jobs-source.js";
import { readCodexSessions } from "../sources/codex-source.js";
import { createSlotReader } from "../sources/slot-source.js";
import { readDeclaredTasks } from "../store/ledger-store.js";
import { readLayout, writeLayout } from "../store/layout-store.js";
import { BoardErrorCode, type BoardActionResult, type BoardLayout, type BoardService, type BoardServiceDeps, type BoardSnapshot, type LayoutChange } from "../types.js";

function revisionOf(content: Omit<BoardSnapshot, "revision" | "generatedAt">): string {
  return createHash("sha1").update(JSON.stringify(content)).digest("hex").slice(0, 16);
}

/**
 * The board over one home: every read assembles the sources afresh, at most
 * once per `MIN_REFRESH_INTERVAL_MS`, and keeps the last snapshots so a page
 * that names its revision hears what changed since. The only file it writes
 * is the user's layout.
 */
export function createBoardService(deps: BoardServiceDeps): BoardService {
  const readSlots = createSlotReader();
  const history: BoardSnapshot[] = [];
  let builtAtMs: number | undefined;

  function buildSnapshot(): BoardSnapshot {
    const nowMs = deps.now();
    const layout = readLayout(deps.paths.layoutFile);
    const sessions = [...readClaudeJobSessions(deps.paths.claudeJobsDir), ...readCodexSessions(deps.paths.codexSessionsDir, nowMs)];
    const tasks = assembleTasks({
      evidence: readSlots(deps.paths.slotsDir, nowMs),
      sessions: sessions,
      declared: readDeclaredTasks(deps.paths.ledgerDir),
      layout: layout,
      nowMs: nowMs,
    });
    const content = {
      mode: deps.mode,
      tasks: tasks,
      buckets: layout.buckets,
      accounts: accountsOf(sessions, readClaudeAccountEmails(deps.paths.claudeGlobalConfigFile)),
      positions: layout.positions,
      vocabulary: BOARD_VOCABULARY,
    };
    return { revision: revisionOf(content), generatedAt: new Date(nowMs).toISOString(), ...content };
  }

  function currentSnapshot(): BoardSnapshot {
    const latest = history[history.length - 1];
    if (latest !== undefined && builtAtMs !== undefined && deps.now() - builtAtMs < MIN_REFRESH_INTERVAL_MS) return latest;
    const built = buildSnapshot();
    builtAtMs = deps.now();
    if (latest?.revision !== built.revision) {
      history.push(built);
      if (history.length > SNAPSHOT_HISTORY_LIMIT) history.shift();
    }
    return history[history.length - 1];
  }

  function applyChange(change: (layout: BoardLayout) => LayoutChange): BoardActionResult {
    const layoutChange = change(readLayout(deps.paths.layoutFile));
    if (layoutChange.error !== undefined) return { isDone: false, error: layoutChange.error };
    writeLayout(deps.paths.layoutFile, layoutChange.layout);
    builtAtMs = undefined;
    return { isDone: true };
  }

  return {
    refresh(sinceRevision) {
      const snapshot = currentSnapshot();
      if (sinceRevision === snapshot.revision) return { isUnchanged: true, notices: [] };
      const previous = history.find((candidate) => candidate.revision === sinceRevision);
      return { isUnchanged: false, snapshot: snapshot, notices: previous === undefined ? [] : noticesBetween(previous, snapshot) };
    },
    createBucket(request) {
      const bucketId = `${NEW_BUCKET_ID_PREFIX}${randomBytes(4).toString("hex")}`;
      const creation = applyChange((layout) =>
        layoutOperations.createBucket(layout, bucketId, {
          name: request.name,
          color: request.color ?? NEW_BUCKET_COLORS[(layout.buckets.length - 1) % NEW_BUCKET_COLORS.length],
          behavior: request.behavior ?? NEW_BUCKET_BEHAVIOR,
        }),
      );
      return creation.isDone ? { ...creation, bucketId: bucketId } : creation;
    },
    updateBucket(bucketId, edit) {
      return applyChange((layout) => layoutOperations.updateBucket(layout, bucketId, edit));
    },
    deleteBucket(bucketId) {
      return applyChange((layout) => layoutOperations.deleteBucket(layout, bucketId));
    },
    moveTask(taskId, bucketId, placement) {
      return applyChange((layout) => layoutOperations.moveTaskToBucket(layout, taskId, bucketId, placement));
    },
    placeTask(component, taskId, placement) {
      return applyChange((layout) => layoutOperations.placeTask(layout, component, taskId, placement));
    },
    linkParent(taskId, parentId) {
      const tasksById = new Map(currentSnapshot().tasks.map((task) => [task.id, task]));
      if (!tasksById.has(taskId)) return { isDone: false, error: boardError(BoardErrorCode.TaskNotFound, { taskId: taskId }) };
      if (parentId !== null) {
        if (!tasksById.has(parentId)) return { isDone: false, error: boardError(BoardErrorCode.TaskNotFound, { taskId: parentId }) };
        for (let current: string | undefined = parentId; current !== undefined; current = tasksById.get(current)?.parentId) {
          if (current === taskId) return { isDone: false, error: boardError(BoardErrorCode.LinkCycle, { taskId: taskId, parentId: parentId }) };
        }
      }
      return applyChange((layout) => layoutOperations.linkParent(layout, taskId, parentId));
    },
  };
}
