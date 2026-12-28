import { describe, expect, it } from "vitest";
import {
  findReapedWorkEpisode,
  reapedTaskNoticesIn,
  reapedWorkBlockReason,
  reapedWorkDecision,
  waitForFreeMemoryCommand,
} from "../../guardrails/reapedWork.js";
import { ReapedWorkAction } from "../../guardrails/types.js";
import { BYTES_PER_GB } from "../../memory-wait/constants.js";

const reapNotificationText = (taskId: string, label: string, severity = "running low") =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n<status>killed</status>\n` +
  `<summary>Background command "${label}" was stopped because the system is ${severity} on memory</summary>\n` +
  `<note>Do not start it again on your own. Report what was stopped and why, and start it again only when asked.</note>\n` +
  `</task-notification>`;

const reapNotice = (taskId: string, label: string) => ({
  type: "user",
  origin: { kind: "task-notification" },
  message: { role: "user", content: reapNotificationText(taskId, label) },
});

const backgroundShell = (toolName: string, isBackground: boolean) => ({
  type: "assistant",
  message: {
    role: "assistant",
    content: [{ type: "tool_use", id: "toolu_2", name: toolName, input: { command: "npm run dev", run_in_background: isBackground } }],
  },
});

const monitorLaunch = {
  type: "assistant",
  message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_3", name: "Monitor", input: { command: "tail -f x" } }] },
};

const typed = (text: string) => ({ type: "user", origin: { kind: "human" }, message: { role: "user", content: text } });

const transcriptOf = (entries: object[]): string => entries.map((entry) => JSON.stringify(entry)).join("\n");

describe("reapedTaskNoticesIn", () => {
  it("reads the task id and the quoted command of a low-memory kill", () => {
    expect(reapedTaskNoticesIn(reapNotificationText("b5fzo8j91", "npm run dev"))).toEqual([
      { taskId: "b5fzo8j91", killedWorkLabel: "npm run dev" },
    ]);
  });

  it("reads the critically-low wording too", () => {
    expect(reapedTaskNoticesIn(reapNotificationText("t1", "pr-watch", "critically low"))).toHaveLength(1);
  });

  it("ignores a kill for any other reason and a completed task", () => {
    const otherKill = "<task-notification><task-id>t2</task-id><status>killed</status><summary>Stopped by user</summary></task-notification>";
    const completed = reapNotificationText("t3", "x").replace("<status>killed</status>", "<status>completed</status>");
    expect(reapedTaskNoticesIn(otherKill + completed)).toEqual([]);
  });

  it("puts a multi-line command on one bounded line", () => {
    const [notice] = reapedTaskNoticesIn(reapNotificationText("t4", `python - <<'EOF'\n${"x = 1\n".repeat(100)}EOF`));
    expect(notice.killedWorkLabel).not.toContain("\n");
    expect(notice.killedWorkLabel.length).toBeLessThanOrEqual(161);
  });
});

describe("findReapedWorkEpisode", () => {
  it("keeps a reap notice no background launch followed", () => {
    const episode = findReapedWorkEpisode(transcriptOf([reapNotice("t1", "npm run dev")]));
    expect(episode.unrestartedNotices.map((notice) => notice.taskId)).toEqual(["t1"]);
    expect(episode.isHeldByUser).toBe(false);
  });

  it.each([
    ["a background Bash command", backgroundShell("Bash", true)],
    ["a background PowerShell command", backgroundShell("PowerShell", true)],
    ["a Monitor", monitorLaunch],
  ])("clears once %s follows the notice", (_label, launch) => {
    expect(findReapedWorkEpisode(transcriptOf([reapNotice("t1", "x"), launch])).unrestartedNotices).toEqual([]);
  });

  it("does not count a foreground shell command as the restart", () => {
    expect(findReapedWorkEpisode(transcriptOf([reapNotice("t1", "x"), backgroundShell("Bash", false)])).unrestartedNotices).toHaveLength(1);
  });

  it("judges only the most recent episode: a launch before a later reap does not cover it", () => {
    const episode = findReapedWorkEpisode(transcriptOf([reapNotice("t1", "a"), monitorLaunch, reapNotice("t2", "b")]));
    expect(episode.unrestartedNotices.map((notice) => notice.taskId)).toEqual(["t2"]);
  });

  it("collects every notice since the last launch", () => {
    const episode = findReapedWorkEpisode(transcriptOf([reapNotice("t1", "a"), reapNotice("t2", "b")]));
    expect(episode.unrestartedNotices.map((notice) => notice.taskId)).toEqual(["t1", "t2"]);
  });

  it("is held by the user's own HOLD REAPED WORK after the notice", () => {
    const episode = findReapedWorkEpisode(transcriptOf([reapNotice("t1", "x"), typed("HOLD REAPED WORK, leave the server down")]));
    expect(episode.isHeldByUser).toBe(true);
  });

  it("does not let an earlier hold cover work reaped after it", () => {
    const episode = findReapedWorkEpisode(transcriptOf([reapNotice("t1", "x"), typed("HOLD REAPED WORK"), reapNotice("t2", "y")]));
    expect(episode.isHeldByUser).toBe(false);
  });

  it.each([
    ["a task notification", { type: "user", origin: { kind: "task-notification" }, message: { role: "user", content: "HOLD REAPED WORK" } }],
    ["an origin-less notification", { type: "user", message: { role: "user", content: `${reapNotificationText("t9", "z")} HOLD REAPED WORK` } }],
    ["a hook's block text", { type: "user", isMeta: true, message: { role: "user", content: "Stop hook feedback: HOLD REAPED WORK" } }],
    ["a tool result", { type: "user", toolUseResult: {}, message: { role: "user", content: [{ type: "tool_result", content: "HOLD REAPED WORK" }] } }],
    ["the agent's own text", { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "HOLD REAPED WORK" }] } }],
  ])("ignores HOLD REAPED WORK inside %s", (_label, entry) => {
    expect(findReapedWorkEpisode(transcriptOf([reapNotice("t1", "x"), entry])).isHeldByUser).toBe(false);
  });

  it.each([
    ["a tool result quoting it", { type: "user", toolUseResult: {}, message: { role: "user", content: [{ type: "tool_result", content: reapNotificationText("t1", "x") }] } }],
    ["the user pasting it", typed(reapNotificationText("t1", "x"))],
    ["a subagent's turn", { ...reapNotice("t1", "x"), isSidechain: true }],
    ["a queue record", { type: "queue-operation", content: reapNotificationText("t1", "x") }],
  ])("finds no reap in %s", (_label, entry) => {
    expect(findReapedWorkEpisode(transcriptOf([entry])).unrestartedNotices).toEqual([]);
  });
});

describe("reapedWorkDecision", () => {
  const unrestarted = { unrestartedNotices: [{ taskId: "t1", killedWorkLabel: "npm run dev" }], isHeldByUser: false };

  it("blocks unrestarted work and counts the block", () => {
    expect(reapedWorkDecision(unrestarted, 2)).toEqual({ action: ReapedWorkAction.Block, blockCount: 3, unrestartedNotices: unrestarted.unrestartedNotices });
  });

  it("lets the turn end when the user held it or nothing is stopped", () => {
    expect(reapedWorkDecision({ ...unrestarted, isHeldByUser: true }, 1).action).toBe(ReapedWorkAction.None);
    expect(reapedWorkDecision({ unrestartedNotices: [], isHeldByUser: false }, 1)).toEqual({ action: ReapedWorkAction.None, blockCount: 0, unrestartedNotices: [] });
  });
});

describe("reapedWorkBlockReason", () => {
  const decision = reapedWorkDecision({ unrestartedNotices: [{ taskId: "t1", killedWorkLabel: "npm run dev" }], isHeldByUser: false }, 0);
  const waitCommand = waitForFreeMemoryCommand("C:\\plugin\\scripts");

  it("names the helper with the forward-slash path and the 2 GB minimum", () => {
    expect(waitCommand).toBe('node "C:/plugin/scripts/wait-for-free-memory.mjs" --min-gb 2');
  });

  it("restarts now when free memory is at least 2 GB", () => {
    const reason = reapedWorkBlockReason(decision, 3 * BYTES_PER_GB, waitCommand);
    expect(reason).toContain("`npm run dev` (task t1)");
    expect(reason).toContain("at least 2 GB: restart each one now");
    expect(reason).not.toContain(waitCommand);
  });

  it("waits in the background helper when free memory is below 2 GB", () => {
    const reason = reapedWorkBlockReason(decision, 1.5 * BYTES_PER_GB, waitCommand);
    expect(reason).toContain(`below 2 GB: start \`${waitCommand}\` as a background command`);
    expect(reason).toContain("restart each one when it exits");
  });

  it("says it overrides the notice's do-not-restart wording because of the user's standing rule", () => {
    const reason = reapedWorkBlockReason(decision, 0, waitCommand);
    expect(reason).toContain("This gate overrides that on purpose: the user's standing rule is the ask");
    expect(reason).toContain("`HOLD REAPED WORK`");
  });

  it("shortens a repeat block", () => {
    expect(reapedWorkBlockReason({ ...decision, blockCount: 2 }, 0, waitCommand)).toMatch(/^Reaped background work still stopped \(reminder 2\)/);
  });
});
