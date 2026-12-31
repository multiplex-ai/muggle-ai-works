/** Tests for the handover lines a run's record, report and progress updates show. */

import { describe, expect, it, vi } from "vitest";

import { UserHandoverOutcomeEnum, UserHandoverStateEnum } from "../mcp/local/services/studio-user-handover-types.js";
import { USER_HANDOVER_OUTCOME_LABELS } from "../mcp/tools/local/user-handover-line-constants.js";
import {
  createUserHandoverProgressListener,
  formatRunUserHandoverLine,
  formatUserHandoverLine,
} from "../mcp/tools/local/user-handover-line.js";

const INSTRUCTION = "Type the security code X texted you, then click Resume";
const WAITING_HANDOVER = {
  state: UserHandoverStateEnum.Waiting,
  instruction: INSTRUCTION,
  stepNumber: 3,
  startedAt: "2026-12-07T10:00:00.000Z",
};
const ENDED_HANDOVER = { ...WAITING_HANDOVER, state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed };

describe("formatUserHandoverLine", () => {
  it("names the instruction while Studio waits", () => {
    expect(formatUserHandoverLine(WAITING_HANDOVER)).toBe(`Waiting for you in the Muggle Test window: ${INSTRUCTION}`);
  });

  it("names the step and the outcome once the wait ended", () => {
    expect(formatUserHandoverLine(ENDED_HANDOVER)).toBe(
      "Handover at step 3: Resumed after the person acted in the Muggle Test window",
    );
  });

  it("has a label for every outcome", () => {
    expect(USER_HANDOVER_OUTCOME_LABELS).toEqual({
      resumed: "Resumed after the person acted in the Muggle Test window",
      timed_out: "Stopped: no one resumed within the handover time limit",
      stopped_by_person: "Stopped by the person in the Muggle Test window",
      cancelled_by_launcher: "Cancelled while waiting for the person",
      no_window: "Needs a person at the computer, and the run had no visible window",
      not_interactive:
        "Needs the person, and the run is not interactive, so it failed without asking; only a muggle-browser-task run asks the person",
    });
  });

  it("says nothing for an ended handover that carries no outcome", () => {
    expect(formatUserHandoverLine({ ...ENDED_HANDOVER, outcome: undefined })).toBe("");
  });
});

describe("formatRunUserHandoverLine", () => {
  it("shows the waiting line while the run is in progress", () => {
    expect(formatRunUserHandoverLine({ status: "pending", userHandover: WAITING_HANDOVER })).toBe(
      `Waiting for you in the Muggle Test window: ${INSTRUCTION}`,
    );
    expect(formatRunUserHandoverLine({ status: "running", userHandover: WAITING_HANDOVER })).toContain("Waiting for you");
  });

  it("shows the outcome line after the run", () => {
    expect(formatRunUserHandoverLine({ status: "failed", userHandover: { ...ENDED_HANDOVER, outcome: UserHandoverOutcomeEnum.TimedOut } })).toBe(
      "Handover at step 3: Stopped: no one resumed within the handover time limit",
    );
  });

  it("never says a finished run still waits, and says nothing for a run with no handover", () => {
    expect(formatRunUserHandoverLine({ status: "failed", userHandover: WAITING_HANDOVER })).toBe("");
    expect(formatRunUserHandoverLine({ status: "passed", userHandover: undefined })).toBe("");
  });
});

describe("createUserHandoverProgressListener", () => {
  it("sends one progress update when the wait starts and one when it ends", () => {
    const reportProgress = vi.fn(async (_progressMessage: string) => undefined);
    const listener = createUserHandoverProgressListener(reportProgress);

    listener?.(WAITING_HANDOVER);
    listener?.(ENDED_HANDOVER);

    expect(reportProgress.mock.calls).toEqual([
      [`Waiting for you in the Muggle Test window: ${INSTRUCTION}`],
      ["Handover at step 3: Resumed after the person acted in the Muggle Test window"],
    ]);
  });

  it("is absent when the call asked for no progress updates", () => {
    expect(createUserHandoverProgressListener(undefined)).toBeUndefined();
  });
});
