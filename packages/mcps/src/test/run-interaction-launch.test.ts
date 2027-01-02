/**
 * What a local run's launch adds for answers and input requests, per run type: only an interactive run gets the switch
 * and secret input requests; it and a run that may type safe entries get the answer key and the safe's saved entries; a
 * shown window alone adds nothing.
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

const { mockIssueRunAnswerKeyAsync, mockListSecretEntryMetadata, mockWriteRunSecretEntriesFileAsync } = vi.hoisted(() => ({
  mockIssueRunAnswerKeyAsync: vi.fn(),
  mockListSecretEntryMetadata: vi.fn(),
  mockWriteRunSecretEntriesFileAsync: vi.fn(),
}));

vi.mock("../mcp/local/services/run-answer/run-answer-key.js", () => ({
  issueRunAnswerKeyAsync: mockIssueRunAnswerKeyAsync,
  forgetRunAnswerKey: vi.fn(),
}));
vi.mock("../mcp/local/services/run-answer/run-secret-entries.js", () => ({
  buildRunSecretEntriesFilePath: vi.fn(),
  listSecretEntryMetadata: mockListSecretEntryMetadata,
  writeRunSecretEntriesFileAsync: mockWriteRunSecretEntriesFileAsync,
}));

import { prepareRunInteractionAsync } from "../mcp/local/services/run-answer/run-interaction.js";

const prepareLaunch = (runType: { isInteractive: boolean; canTypeSafeEntries: boolean }, savedEntries = [SAVED_CARD]) => {
  mockIssueRunAnswerKeyAsync.mockResolvedValue(ANSWER_KEY);
  mockListSecretEntryMetadata.mockReturnValue(savedEntries);
  mockWriteRunSecretEntriesFileAsync.mockResolvedValue([SAVED_CARD]);
  return prepareRunInteractionAsync({ tempDir: "/muggle-temp", runId: "run-1", ...runType });
};

describe("prepareRunInteractionAsync", () => {
  it("adds nothing to a launch with no interactive field, window shown or not: no switch, no secret requests, no key", async () => {
    mockIssueRunAnswerKeyAsync.mockClear();

    const runInteraction = await prepareLaunch({ isInteractive: false, canTypeSafeEntries: false });

    expect(runInteraction).toEqual({ actionParams: {}, studioEnv: {} });
    expect(mockIssueRunAnswerKeyAsync).not.toHaveBeenCalled();
  });

  it("gives an explicitly interactive run both switches, the saved entries and the answer key", async () => {
    const runInteraction = await prepareLaunch({ isInteractive: true, canTypeSafeEntries: false });

    expect(runInteraction).toEqual({
      actionParams: { interactive: true, secretInputRequests: true, savedSecretEntries: [SAVED_CARD] },
      studioEnv: { MUGGLE_RUN_ANSWER_KEY: ANSWER_KEY.toString("base64") },
    });
  });

  it("gives a run that may type safe entries, but is not interactive, only the key and the saved entries", async () => {
    const runInteraction = await prepareLaunch({ isInteractive: false, canTypeSafeEntries: true });

    expect(runInteraction).toEqual({
      actionParams: { savedSecretEntries: [SAVED_CARD] },
      studioEnv: { MUGGLE_RUN_ANSWER_KEY: ANSWER_KEY.toString("base64") },
    });
  });

  it("adds nothing to a run that may type safe entries while the safe holds no account or card", async () => {
    mockIssueRunAnswerKeyAsync.mockClear();

    const runInteraction = await prepareLaunch({ isInteractive: false, canTypeSafeEntries: true }, []);

    expect(runInteraction).toEqual({ actionParams: {}, studioEnv: {} });
    expect(mockIssueRunAnswerKeyAsync).not.toHaveBeenCalled();
  });
});
