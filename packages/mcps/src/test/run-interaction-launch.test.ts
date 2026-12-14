/**
 * What a local run's launch adds for answers and input requests, per run type: an attended run (window shown) gets
 * secret input requests, the answer key and the safe's saved entries even when the call blocks for the run's end.
 */
import { describe, expect, it, vi } from "vitest";

import { SecretEntryKindEnum } from "../mcp/local/services/studio-user-handover-types.js";

const ANSWER_KEY = Buffer.alloc(32, 7);
const SAVED_CARD = {
  name: "payment_card_golfnow_com",
  kind: SecretEntryKindEnum.PaymentCard,
  site: "golfnow.com",
  fieldNames: ["number", "expiry", "cardholderName", "billingPostalCode"],
  hint: "Visa •••• 4242",
};

const { mockIssueRunAnswerKeyAsync, mockWriteRunSecretEntriesFileAsync } = vi.hoisted(() => ({
  mockIssueRunAnswerKeyAsync: vi.fn(),
  mockWriteRunSecretEntriesFileAsync: vi.fn(),
}));

vi.mock("../mcp/local/services/run-answer/run-answer-key.js", () => ({
  issueRunAnswerKeyAsync: mockIssueRunAnswerKeyAsync,
  forgetRunAnswerKey: vi.fn(),
}));
vi.mock("../mcp/local/services/run-answer/run-secret-entries.js", () => ({
  buildRunSecretEntriesFilePath: vi.fn(),
  writeRunSecretEntriesFileAsync: mockWriteRunSecretEntriesFileAsync,
}));

import { prepareRunInteractionAsync } from "../mcp/local/services/run-answer/run-interaction.js";

const prepareLaunch = (runType: { isInteractive: boolean; isWindowShown: boolean; isTypingSafeEntries: boolean }) => {
  mockIssueRunAnswerKeyAsync.mockResolvedValue(ANSWER_KEY);
  mockWriteRunSecretEntriesFileAsync.mockResolvedValue([SAVED_CARD]);
  return prepareRunInteractionAsync({ tempDir: "/muggle-temp", runId: "run-1", ...runType });
};

describe("prepareRunInteractionAsync", () => {
  it("gives a blocking attended run secret input requests, the saved entries and the answer key", async () => {
    const runInteraction = await prepareLaunch({ isInteractive: false, isWindowShown: true, isTypingSafeEntries: false });

    expect(runInteraction).toEqual({
      actionParams: { secretInputRequests: true, savedSecretEntries: [SAVED_CARD] },
      studioEnv: { MUGGLE_RUN_ANSWER_KEY: ANSWER_KEY.toString("base64") },
    });
  });

  it("gives an interactive run both switches, window shown or not", async () => {
    for (const isWindowShown of [true, false]) {
      const runInteraction = await prepareLaunch({ isInteractive: true, isWindowShown: isWindowShown, isTypingSafeEntries: false });

      expect(runInteraction.actionParams).toEqual({
        interactive: true,
        secretInputRequests: true,
        savedSecretEntries: [SAVED_CARD],
      });
    }
  });

  it("gives a hidden replay that types safe entries only the key and the saved entries", async () => {
    const runInteraction = await prepareLaunch({ isInteractive: false, isWindowShown: false, isTypingSafeEntries: true });

    expect(runInteraction).toEqual({
      actionParams: { savedSecretEntries: [SAVED_CARD] },
      studioEnv: { MUGGLE_RUN_ANSWER_KEY: ANSWER_KEY.toString("base64") },
    });
  });

  it("launches a hidden, non-interactive run exactly as before", async () => {
    mockIssueRunAnswerKeyAsync.mockClear();

    const runInteraction = await prepareLaunch({ isInteractive: false, isWindowShown: false, isTypingSafeEntries: false });

    expect(runInteraction).toEqual({ actionParams: {}, studioEnv: {} });
    expect(mockIssueRunAnswerKeyAsync).not.toHaveBeenCalled();
  });
});
