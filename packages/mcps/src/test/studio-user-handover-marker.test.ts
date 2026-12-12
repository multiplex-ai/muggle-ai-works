/** Tests for reading Studio's handover lines, keeping the run's lock through a wait, and building the run's handover record. */

import { describe, expect, it, vi } from "vitest";

import {
  USER_HANDOVER_END_REPORT_GRACE_MS,
  USER_HANDOVER_TIMEOUT_MAX_SECONDS,
} from "../mcp/local/services/studio-user-handover-constants.js";
import {
  buildRunUserHandover,
  createHandoverLockListener,
  createStudioUserHandoverStdoutReader,
  parseStudioUserHandoverLine,
  resolveLongestHandoverWaitMs,
} from "../mcp/local/services/studio-user-handover-marker.js";
import { UserHandoverOutcomeEnum, UserHandoverStateEnum } from "../mcp/local/services/studio-user-handover-types.js";

vi.mock("../shared/logger.js", () => ({
  getLogger: () => ({
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
  }),
}));

const INSTRUCTION = "Type the security code X texted you, then click Resume";
const WAITING_LINE = `[muggle-user-handover] {"state":"waiting","instruction":"${INSTRUCTION}","stepNumber":3,"timeoutSeconds":300}`;
const ENDED_LINE = `[muggle-user-handover] {"state":"ended","instruction":"${INSTRUCTION}","stepNumber":3,"outcome":"resumed"}`;
const WAITING_EVENT = {
  state: UserHandoverStateEnum.Waiting,
  instruction: INSTRUCTION,
  stepNumber: 3,
  timeoutSeconds: 300,
};
const ENDED_EVENT = {
  state: UserHandoverStateEnum.Ended,
  instruction: INSTRUCTION,
  stepNumber: 3,
  outcome: UserHandoverOutcomeEnum.Resumed,
};

function createLockHandleSpy() {
  return {
    release: vi.fn(async () => undefined),
    yieldForSessionWait: vi.fn(async () => undefined),
    reclaimAfterSessionWait: vi.fn(async () => undefined),
    extendHoldDeadline: vi.fn(async (_extensionMs: number) => undefined),
  };
}

describe("parseStudioUserHandoverLine", () => {
  it("reads a waiting line and an ended line, CRLF included", () => {
    expect(parseStudioUserHandoverLine(WAITING_LINE)).toEqual(WAITING_EVENT);
    expect(parseStudioUserHandoverLine(`${ENDED_LINE}\r`)).toEqual(ENDED_EVENT);
  });

  it("reads every outcome Studio reports", () => {
    for (const outcome of Object.values(UserHandoverOutcomeEnum)) {
      const endedLine = `[muggle-user-handover] {"state":"ended","instruction":"Approve the prompt","stepNumber":1,"outcome":"${outcome}"}`;
      expect(parseStudioUserHandoverLine(endedLine)?.outcome).toBe(outcome);
    }
  });

  it("reads a waiting line that names no time limit", () => {
    const waitingLine = '[muggle-user-handover] {"state":"waiting","instruction":"Approve the prompt","stepNumber":2}';
    expect(parseStudioUserHandoverLine(waitingLine)).toEqual({
      state: UserHandoverStateEnum.Waiting,
      instruction: "Approve the prompt",
      stepNumber: 2,
    });
  });

  it("ignores other lines, malformed payloads and unknown values", () => {
    const malformedLines = [
      "[studio] run started",
      "[muggle-session-scope] {\"state\":\"waiting\"}",
      "[muggle-user-handover] {not json",
      "[muggle-user-handover] null",
      "[muggle-user-handover] [1,2]",
      '[muggle-user-handover] {"state":"paused","instruction":"Approve","stepNumber":1}',
      '[muggle-user-handover] {"state":"ended","instruction":"Approve","stepNumber":1,"outcome":"skipped"}',
      '[muggle-user-handover] {"state":"ended","instruction":"Approve","stepNumber":1}',
      '[muggle-user-handover] {"state":"waiting","instruction":"","stepNumber":1}',
      '[muggle-user-handover] {"state":"waiting","instruction":"Approve","stepNumber":0}',
      '[muggle-user-handover] {"state":"waiting","instruction":"Approve","stepNumber":"3"}',
      '[muggle-user-handover] {"state":"waiting","instruction":"Approve","stepNumber":1,"timeoutSeconds":"300"}',
    ];
    for (const malformedLine of malformedLines) {
      expect(parseStudioUserHandoverLine(malformedLine)).toBeNull();
    }
  });
});

describe("createStudioUserHandoverStdoutReader", () => {
  it("tells the listener each event in order, including a line split across chunks", () => {
    const listener = vi.fn();
    const readStdout = createStudioUserHandoverStdoutReader(listener);

    readStdout(`[studio] step 3\n${WAITING_LINE.slice(0, 25)}`);
    readStdout(WAITING_LINE.slice(25, 70));
    readStdout(`${WAITING_LINE.slice(70)}\n[studio] waiting for the person\n${ENDED_LINE}`);
    expect(listener.mock.calls).toEqual([[WAITING_EVENT]]);

    readStdout("\n");
    expect(listener.mock.calls).toEqual([[WAITING_EVENT], [ENDED_EVENT]]);
  });

  it("never calls the listener for malformed handover lines or a Studio that prints none", () => {
    const listener = vi.fn();
    const readStdout = createStudioUserHandoverStdoutReader(listener);

    readStdout("[studio] booting\n[muggle-user-handover] {broken\n[studio] run finished\n");

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("resolveLongestHandoverWaitMs", () => {
  it("is Studio's handover time limit plus the grace to report the end", () => {
    expect(resolveLongestHandoverWaitMs(WAITING_EVENT)).toBe(300_000 + USER_HANDOVER_END_REPORT_GRACE_MS);
  });

  it("assumes the longest time limit a caller may set when Studio names none", () => {
    expect(resolveLongestHandoverWaitMs({ ...WAITING_EVENT, timeoutSeconds: undefined })).toBe(
      USER_HANDOVER_TIMEOUT_MAX_SECONDS * 1000 + USER_HANDOVER_END_REPORT_GRACE_MS,
    );
  });
});

describe("createHandoverLockListener", () => {
  it("extends the run's hold deadline by the longest wait when a wait starts, and keeps the lock", () => {
    const lockHandle = createLockHandleSpy();
    const listener = createHandoverLockListener(lockHandle);

    listener(WAITING_EVENT);
    listener(ENDED_EVENT);

    expect(lockHandle.extendHoldDeadline.mock.calls).toEqual([[resolveLongestHandoverWaitMs(WAITING_EVENT)]]);
    expect(lockHandle.yieldForSessionWait).not.toHaveBeenCalled();
    expect(lockHandle.release).not.toHaveBeenCalled();
  });

  it("keeps the run going when the lock cannot extend", async () => {
    const lockHandle = createLockHandleSpy();
    lockHandle.extendHoldDeadline.mockRejectedValueOnce(new Error("lock file unreadable"));

    expect(() => createHandoverLockListener(lockHandle)(WAITING_EVENT)).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

describe("buildRunUserHandover", () => {
  const WAIT_STARTED_AT = "2026-12-07T10:00:00.000Z";
  const ENDED_AT = "2026-12-07T10:02:00.000Z";

  it("records a wait as waiting, started when it was reported", () => {
    expect(buildRunUserHandover({ handoverEvent: WAITING_EVENT, previousHandover: undefined, reportedAt: WAIT_STARTED_AT })).toEqual({
      state: UserHandoverStateEnum.Waiting,
      instruction: INSTRUCTION,
      stepNumber: 3,
      startedAt: WAIT_STARTED_AT,
    });
  });

  it("keeps the wait's start time on the ending that closes it", () => {
    const waitingHandover = buildRunUserHandover({
      handoverEvent: WAITING_EVENT,
      previousHandover: undefined,
      reportedAt: WAIT_STARTED_AT,
    });

    expect(buildRunUserHandover({ handoverEvent: ENDED_EVENT, previousHandover: waitingHandover, reportedAt: ENDED_AT })).toEqual({
      state: UserHandoverStateEnum.Ended,
      instruction: INSTRUCTION,
      stepNumber: 3,
      startedAt: WAIT_STARTED_AT,
      outcome: UserHandoverOutcomeEnum.Resumed,
    });
  });

  it("starts an ending with no wait before it, as a run with no window reports, when it arrives", () => {
    const noWindowEvent = { ...ENDED_EVENT, stepNumber: 4, outcome: UserHandoverOutcomeEnum.NoWindow };
    const earlierHandover = buildRunUserHandover({ handoverEvent: ENDED_EVENT, previousHandover: undefined, reportedAt: WAIT_STARTED_AT });

    expect(buildRunUserHandover({ handoverEvent: noWindowEvent, previousHandover: earlierHandover, reportedAt: ENDED_AT })).toMatchObject({
      stepNumber: 4,
      startedAt: ENDED_AT,
      outcome: UserHandoverOutcomeEnum.NoWindow,
    });
  });
});

describe("parseStudioUserHandoverLine with answers and input requests", () => {
  it("keeps a newer Studio's wait identity, screenshot, side, message flag, request and entry when well-formed", () => {
    const waitingLine = `[muggle-user-handover] ${JSON.stringify({
      state: "waiting",
      instruction: "Publish?",
      stepNumber: 2,
      timeoutSeconds: 300,
      handoverId: "h-1",
      screenshotPath: "C:/tmp/run_handover_h-1.png",
      inputRequest: { kind: "confirmation", prompt: "Publish this post?", content: "Launch day!" },
    })}`;
    expect(parseStudioUserHandoverLine(waitingLine)).toEqual({
      state: "waiting",
      instruction: "Publish?",
      stepNumber: 2,
      timeoutSeconds: 300,
      handoverId: "h-1",
      screenshotPath: "C:/tmp/run_handover_h-1.png",
      inputRequest: { kind: "confirmation", prompt: "Publish this post?", content: "Launch day!" },
    });
    const endedLine = `[muggle-user-handover] ${JSON.stringify({
      state: "ended",
      instruction: "Act",
      stepNumber: 2,
      outcome: "resumed",
      handoverId: "h-1",
      answeredFrom: "agent",
      withMessage: true,
      secretEntry: { name: "account_x_com", kind: "account", site: "x.com", fieldNames: ["identifier"], hint: "s•••@x.com" },
    })}`;
    expect(parseStudioUserHandoverLine(endedLine)).toMatchObject({
      answeredFrom: "agent",
      withMessage: true,
      secretEntry: { name: "account_x_com", hint: "s•••@x.com" },
    });
  });

  it("drops malformed new fields and still reads the line", () => {
    const line = `[muggle-user-handover] ${JSON.stringify({
      state: "ended",
      instruction: "Act",
      stepNumber: 2,
      outcome: "not_interactive",
      answeredFrom: "phone",
      inputRequest: { kind: "telepathy", prompt: "?" },
      secretEntry: { name: "x" },
    })}`;
    expect(parseStudioUserHandoverLine(line)).toEqual({ state: "ended", instruction: "Act", stepNumber: 2, outcome: "not_interactive" });
  });

  it("reads a submitted secret only with its wait's identity", () => {
    const submitted = { state: "submitted", instruction: "Sign in", stepNumber: 1 };
    expect(parseStudioUserHandoverLine(`[muggle-user-handover] ${JSON.stringify(submitted)}`)).toBeNull();
    expect(parseStudioUserHandoverLine(`[muggle-user-handover] ${JSON.stringify({ ...submitted, handoverId: "h-2" })}`)).toMatchObject({
      state: "submitted",
      handoverId: "h-2",
    });
  });

  it("keeps the start-of-wait screenshot on the record only while the wait lasts", () => {
    const waitingRecord = buildRunUserHandover({
      handoverEvent: { state: UserHandoverStateEnum.Waiting, instruction: "Act", stepNumber: 1, handoverId: "h-3", screenshotPath: "C:/s.png" },
      previousHandover: undefined,
      reportedAt: "t1",
    });
    expect(waitingRecord).toMatchObject({ handoverId: "h-3", screenshotPath: "C:/s.png" });
    const endedRecord = buildRunUserHandover({
      handoverEvent: { state: UserHandoverStateEnum.Ended, instruction: "Act", stepNumber: 1, handoverId: "h-3", screenshotPath: "C:/s.png", outcome: UserHandoverOutcomeEnum.Resumed },
      previousHandover: waitingRecord,
      reportedAt: "t2",
    });
    expect(endedRecord.screenshotPath).toBeUndefined();
    expect(endedRecord.startedAt).toBe("t1");
  });
});
