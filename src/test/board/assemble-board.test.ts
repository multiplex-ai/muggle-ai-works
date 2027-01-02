import { describe, expect, it } from "vitest";
import { UNSORTED_BUCKET_ID } from "../../board/constants.js";
import { assembleTasks, declaredTaskIdOf } from "../../board/model/assemble-board.js";
import { emptyLayout } from "../../board/store/layout-store.js";
import { DeliverableKind, DeliverableState, NotificationBehavior, SessionActivity, TaskStatus, type AssembleInput, type SessionEvidence } from "../../board/types.js";
import { WorkSessionAgent } from "../../watch/types.js";
import { minutesAgo, TEST_NOW_MS, testDeliverable, testEvidence, testSession } from "./board-fixtures.js";

function sessionEvidence(sessionId: string, fields: { activity?: SessionActivity; pullRequestLinks?: string[]; accountId?: string; agent?: WorkSessionAgent } = {}): SessionEvidence {
  return {
    session: { ...testSession({ sessionId: sessionId, activity: fields.activity, accountId: fields.accountId }), agent: fields.agent ?? WorkSessionAgent.Claude },
    goal: `goal of ${sessionId}`,
    pullRequestLinks: fields.pullRequestLinks ?? [],
  };
}

function input(fields: Partial<AssembleInput>): AssembleInput {
  return { evidence: [], sessions: [], declared: [], layout: emptyLayout(), nowMs: TEST_NOW_MS, ...fields };
}

describe("assembleTasks", () => {
  it("makes each undeclared session its own task, by agent", () => {
    const tasks = assembleTasks(input({ sessions: [sessionEvidence("s1"), sessionEvidence("x1", { agent: WorkSessionAgent.Codex, accountId: "acct" })] }));
    expect(tasks.map((task) => task.id).sort()).toEqual(["claude:s1", "codex:x1"]);
    expect(tasks.find((task) => task.id === "codex:x1")?.accountIds).toEqual(["acct"]);
    expect(tasks.every((task) => task.bucketId === UNSORTED_BUCKET_ID)).toBe(true);
  });

  it("files a session that joined a declared task under that task", () => {
    const declared = { id: "newsletter", goal: "Newsletter", sessionIds: ["s1"], deliverables: [testDeliverable(DeliverableKind.Spec, DeliverableState.Drafting)], updatedAt: minutesAgo(30) };
    const tasks = assembleTasks(input({ declared: [declared], sessions: [sessionEvidence("s1")] }));
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ id: "task:newsletter", goal: "Newsletter", status: TaskStatus.Working });
    expect(tasks[0].sessions.map((session) => session.sessionId)).toEqual(["s1"]);
    expect(Date.parse(tasks[0].updatedAt)).toBe(Date.parse(minutesAgo(1)));
  });

  it("links a slot to its watcher owner's task, else to the session listing its PR", () => {
    const pr = { ...testDeliverable(DeliverableKind.PullRequest, DeliverableState.Open, "r#7"), link: "https://github.com/o/r/pull/7" };
    const tasks = assembleTasks(
      input({
        sessions: [sessionEvidence("owner"), sessionEvidence("lister", { pullRequestLinks: ["https://github.com/o/r/pull/7"] })],
        evidence: [testEvidence({ id: "slot:a", ownerSessionId: "owner" }), testEvidence({ id: "slot:b", deliverables: [pr] })],
      }),
    );
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect(byId.get("slot:a")?.parentId).toBe("claude:owner");
    expect(byId.get("slot:b")?.parentId).toBe("claude:lister");
    expect(byId.get("claude:owner")?.childIds).toEqual(["slot:a"]);
  });

  it("lets a ledger's parent beat the watcher owner, and the user's link beat both", () => {
    const declaredParent = { id: "child", goal: "Child", parentId: "parent", sessionIds: [], deliverables: [], updatedAt: minutesAgo(1) };
    const parent = { id: "parent", goal: "Parent", sessionIds: [], deliverables: [], updatedAt: minutesAgo(1) };
    const layout = { ...emptyLayout(), parentLinks: { "slot:a": null, "task:child": "claude:owner" } };
    const tasks = assembleTasks(input({ declared: [declaredParent, parent], sessions: [sessionEvidence("owner")], evidence: [testEvidence({ id: "slot:a", ownerSessionId: "owner" })], layout: layout }));
    const byId = new Map(tasks.map((task) => [task.id, task]));
    expect(byId.get("slot:a")?.parentId).toBeUndefined();
    expect(byId.get("task:child")?.parentId).toBe("claude:owner");
  });

  it("drops a link that would make a cycle, and one to a task that is gone", () => {
    const layout = { ...emptyLayout(), parentLinks: { "claude:a": "claude:b", "claude:b": "claude:a", "claude:c": "claude:missing" } };
    const tasks = assembleTasks(input({ sessions: [sessionEvidence("a"), sessionEvidence("b"), sessionEvidence("c")], layout: layout }));
    const linked = tasks.filter((task) => task.parentId !== undefined);
    expect(linked.length).toBeLessThanOrEqual(1);
    expect(tasks.find((task) => task.id === "claude:c")?.parentId).toBeUndefined();
  });

  it("marks a parent whose sub-task needs the user, sorts what needs the user first, and files tasks by the layout", () => {
    const layout = emptyLayout();
    layout.buckets.push({ id: "now", name: "Now", color: "#d9542b", behavior: NotificationBehavior.CloselyFollow, isUnsorted: false });
    layout.taskBuckets = { "slot:blocked": "now", "claude:owner": "gone-bucket" };
    const tasks = assembleTasks(
      input({
        sessions: [sessionEvidence("owner", { activity: SessionActivity.Waiting })],
        evidence: [testEvidence({ id: "slot:blocked", ownerSessionId: "owner", hasOpenDecision: true })],
        layout: layout,
      }),
    );
    expect(tasks[0]).toMatchObject({ id: "slot:blocked", status: TaskStatus.NeedsYou, bucketId: "now" });
    expect(tasks[1]).toMatchObject({ id: "claude:owner", hasSubTaskNeedingYou: true, bucketId: UNSORTED_BUCKET_ID });
  });

  it("keeps a declared id that already names its source", () => {
    expect(declaredTaskIdOf("claude:abc")).toBe("claude:abc");
    expect(declaredTaskIdOf("rotate-keys")).toBe("task:rotate-keys");
  });
});
