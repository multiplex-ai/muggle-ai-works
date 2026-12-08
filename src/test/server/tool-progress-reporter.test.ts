import { describe, expect, it, vi } from "vitest";

const { warnSpy } = vi.hoisted(() => ({ warnSpy: vi.fn() }));

vi.mock("../../../packages/mcps/src/index.js", () => ({
  createChildLogger: vi.fn(() => ({ info: vi.fn(), warn: warnSpy, error: vi.fn() })),
}));

import { createToolProgressReporter } from "../../server/tool-progress-reporter.js";

describe("createToolProgressReporter", () => {
  it("sends each update under the call's progress token, its progress one higher than the last", async () => {
    const sendNotification = vi.fn(async () => undefined);
    const reportProgress = createToolProgressReporter({
      progressToken: "call-7",
      sendNotification: sendNotification,
      correlationId: "c1",
    });

    await reportProgress?.("Waiting for you in the Muggle Test window: Approve the prompt");
    await reportProgress?.("Handover at step 2: Resumed after the person acted in the Muggle Test window");

    expect(sendNotification.mock.calls).toEqual([
      [
        {
          method: "notifications/progress",
          params: { progressToken: "call-7", progress: 1, message: "Waiting for you in the Muggle Test window: Approve the prompt" },
        },
      ],
      [
        {
          method: "notifications/progress",
          params: {
            progressToken: "call-7",
            progress: 2,
            message: "Handover at step 2: Resumed after the person acted in the Muggle Test window",
          },
        },
      ],
    ]);
  });

  it("is absent for a call with no progress token or no way to notify", () => {
    expect(
      createToolProgressReporter({ progressToken: undefined, sendNotification: vi.fn(async () => undefined), correlationId: "c2" }),
    ).toBeUndefined();
    expect(createToolProgressReporter({ progressToken: 0, sendNotification: undefined, correlationId: "c3" })).toBeUndefined();
  });

  it("never rejects when the host does not take an update", async () => {
    const reportProgress = createToolProgressReporter({
      progressToken: 0,
      sendNotification: vi.fn(async () => {
        throw new Error("transport closed");
      }),
      correlationId: "c4",
    });

    await expect(reportProgress?.("Waiting for you in the Muggle Test window: Approve the prompt")).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalledWith("Host did not take a tool progress update", { error: "transport closed" });
  });
});
