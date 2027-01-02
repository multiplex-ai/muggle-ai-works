import { describe, expect, it } from "vitest";
import { deriveTaskStatus, isTaskArchived } from "../../board/model/task-status.js";
import { DeliverableKind, DeliverableState, SessionActivity, TaskStatus } from "../../board/types.js";
import { minutesAgo, TEST_NOW_MS, testDeliverable, testSession } from "./board-fixtures.js";

const base = { sessions: [], deliverables: [], hasOpenDecision: false, hasLiveWatcher: false, updatedAt: minutesAgo(1) };

describe("deriveTaskStatus", () => {
  it("needs the user on an open decision, a failing E2E or a blocked session, whatever else holds", () => {
    const working = [testSession({ sessionId: "a", activity: SessionActivity.Working })];
    expect(deriveTaskStatus({ ...base, sessions: working, hasOpenDecision: true }, TEST_NOW_MS)).toBe(TaskStatus.NeedsYou);
    expect(deriveTaskStatus({ ...base, sessions: working, deliverables: [testDeliverable(DeliverableKind.PullRequest, DeliverableState.E2eFailing)] }, TEST_NOW_MS)).toBe(TaskStatus.NeedsYou);
    expect(deriveTaskStatus({ ...base, sessions: [testSession({ sessionId: "b", activity: SessionActivity.Blocked })] }, TEST_NOW_MS)).toBe(TaskStatus.NeedsYou);
  });

  it("is done when every deliverable completed or closed and no session still works", () => {
    const deliverables = [testDeliverable(DeliverableKind.PullRequest, DeliverableState.Merged), testDeliverable(DeliverableKind.PullRequest, DeliverableState.Closed, "old")];
    expect(deriveTaskStatus({ ...base, deliverables: deliverables, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Done })] }, TEST_NOW_MS)).toBe(TaskStatus.Done);
    expect(deriveTaskStatus({ ...base, deliverables: deliverables, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Working })] }, TEST_NOW_MS)).toBe(TaskStatus.Working);
    expect(deriveTaskStatus({ ...base, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Done })] }, TEST_NOW_MS)).toBe(TaskStatus.Done);
  });

  it("fails on a failed session, a failed milestone, or only closed PRs", () => {
    expect(deriveTaskStatus({ ...base, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Failed })] }, TEST_NOW_MS)).toBe(TaskStatus.Failed);
    expect(deriveTaskStatus({ ...base, deliverables: [testDeliverable(DeliverableKind.Milestone, DeliverableState.Failed)] }, TEST_NOW_MS)).toBe(TaskStatus.Failed);
    expect(deriveTaskStatus({ ...base, deliverables: [testDeliverable(DeliverableKind.PullRequest, DeliverableState.Closed)] }, TEST_NOW_MS)).toBe(TaskStatus.Failed);
  });

  it("waits on a live watcher, an idle session or declarations alone, until the stale threshold", () => {
    const open = [testDeliverable(DeliverableKind.PullRequest, DeliverableState.Open)];
    expect(deriveTaskStatus({ ...base, deliverables: open, hasLiveWatcher: true, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Gone })] }, TEST_NOW_MS)).toBe(TaskStatus.Waiting);
    expect(deriveTaskStatus({ ...base, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Waiting })] }, TEST_NOW_MS)).toBe(TaskStatus.Waiting);
    expect(deriveTaskStatus({ ...base, deliverables: [testDeliverable(DeliverableKind.Milestone, DeliverableState.Pending)] }, TEST_NOW_MS)).toBe(TaskStatus.Waiting);
    expect(deriveTaskStatus({ ...base, updatedAt: minutesAgo(181), sessions: [testSession({ sessionId: "a", activity: SessionActivity.Working })] }, TEST_NOW_MS)).toBe(TaskStatus.Stale);
    expect(deriveTaskStatus({ ...base, deliverables: open, sessions: [testSession({ sessionId: "a", activity: SessionActivity.Gone })] }, TEST_NOW_MS)).toBe(TaskStatus.Stale);
  });
});

describe("isTaskArchived", () => {
  it("hides finished tasks after a day and idle ones after a week, never one that needs the user", () => {
    expect(isTaskArchived(TaskStatus.Done, minutesAgo(23 * 60), TEST_NOW_MS)).toBe(false);
    expect(isTaskArchived(TaskStatus.Done, minutesAgo(25 * 60), TEST_NOW_MS)).toBe(true);
    expect(isTaskArchived(TaskStatus.Failed, minutesAgo(25 * 60), TEST_NOW_MS)).toBe(true);
    expect(isTaskArchived(TaskStatus.Stale, minutesAgo(25 * 60), TEST_NOW_MS)).toBe(false);
    expect(isTaskArchived(TaskStatus.Stale, minutesAgo(8 * 24 * 60), TEST_NOW_MS)).toBe(true);
    expect(isTaskArchived(TaskStatus.NeedsYou, minutesAgo(30 * 24 * 60), TEST_NOW_MS)).toBe(false);
  });
});
