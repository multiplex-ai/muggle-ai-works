/**
 * Answers from the coding agent's chat and input requests on the launcher side: the per-run answer key, sealed
 * answers, the respond tool's refusals and confirmation, run-wait, secret entries in the local safe, and the first
 * wait an interactive call returns at.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const homeDirState = vi.hoisted(() => ({ path: "" }));
const runStore = vi.hoisted(() => ({ records: new Map<string, unknown>() }));
const { mockPresentInputRequestAsync } = vi.hoisted(() => ({ mockPresentInputRequestAsync: vi.fn() }));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => homeDirState.path }));
vi.mock("../mcp/local/services/input-request/input-request-presentation.js", () => ({
  presentInputRequestAsync: mockPresentInputRequestAsync,
}));
vi.mock("../mcp/local/services/run-result-storage-service.js", () => ({
  getRunResultStorageService: () => ({ getRunResult: (runId: string) => runStore.records.get(runId) }),
}));

import { openSealedSecretValue, SecretSafeKeyStoreBackend, type ISecretSafeKeyStore } from "../mcp/local/services/secret-safe/index.js";
import { readSecretSafeIndex } from "../mcp/local/services/secret-safe/secret-safe-store.js";
import { issueRunAnswerKeyAsync, forgetRunAnswerKey, resolveRunAnswerKeyAsync } from "../mcp/local/services/run-answer/run-answer-key.js";
import { respondToRunHandoverAsync } from "../mcp/local/services/run-answer/run-handover-respond.js";
import { waitForRunEndOrWaitAsync } from "../mcp/local/services/run-answer/run-wait.js";
import { buildSecretEntryHint, buildSecretEntryName } from "../mcp/local/services/run-answer/secret-entry-naming.js";
import {
  listSecretEntryMetadata,
  readSecretEntryFieldValuesAsync,
  saveSecretEntryToSafeAsync,
  writeRunSecretEntriesFileAsync,
} from "../mcp/local/services/run-answer/run-secret-entries.js";
import { cleanupRunInteractionAsync } from "../mcp/local/services/run-answer/run-interaction.js";
import {
  SecretEntryKindEnum,
  UserHandoverAnswerActionEnum,
  UserHandoverAnswerSourceEnum,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
  InputRequestKindEnum,
} from "../mcp/local/services/studio-user-handover-types.js";
import { createFirstRunWaitSignal } from "../mcp/tools/local/first-run-wait-signal.js";
import { formatUserHandoverLine } from "../mcp/tools/local/user-handover-line.js";

const RUN_ID = "0b6a8c3e-5d2f-4c1a-9e7b-2f4d6a8c0e1f";
const HANDOVER_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
let tempDir: string;

function createInMemoryKeyStore(): ISecretSafeKeyStore {
  let storedDataKey: Buffer | null = null;
  return {
    backend: SecretSafeKeyStoreBackend.LibSecret,
    readDataKey: async () => storedDataKey,
    writeDataKey: async (dataKey) => {
      storedDataKey = Buffer.from(dataKey);
    },
  };
}

function storeWaitingRun(handoverOverrides: Record<string, unknown> = {}): void {
  runStore.records.set(RUN_ID, {
    id: RUN_ID,
    status: "running",
    userHandover: {
      state: UserHandoverStateEnum.Waiting,
      instruction: "Check the form, then click Resume",
      stepNumber: 3,
      startedAt: "2026-12-12T10:00:00.000Z",
      handoverId: HANDOVER_ID,
      ...handoverOverrides,
    },
  });
}

function readAnswerFile(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(tempDir, `${RUN_ID}_handover_answer`), "utf-8")) as Record<string, unknown>;
}

const respond = (answer: { action: UserHandoverAnswerActionEnum; message?: string; value?: string }) =>
  respondToRunHandoverAsync({ runId: RUN_ID, tempDir: tempDir, formatOutcomeLine: formatUserHandoverLine, ...answer });

beforeEach(() => {
  homeDirState.path = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-run-answer-"));
  tempDir = path.join(homeDirState.path, "temp");
  fs.mkdirSync(tempDir, { recursive: true });
  runStore.records.clear();
});

afterEach(() => {
  forgetRunAnswerKey(RUN_ID);
  vi.useRealTimers();
  fs.rmSync(homeDirState.path, { recursive: true, force: true });
});

describe("the run answer key", () => {
  it("derives the same key in any process from the safe's data key, and differs per run", async () => {
    const keyStore = createInMemoryKeyStore();
    const issuedKey = await issueRunAnswerKeyAsync(RUN_ID, keyStore);
    forgetRunAnswerKey(RUN_ID);
    expect((await resolveRunAnswerKeyAsync(RUN_ID, keyStore))?.equals(issuedKey)).toBe(true);
    expect((await resolveRunAnswerKeyAsync("another-run", keyStore))?.equals(issuedKey)).toBe(false);
    expect(issuedKey).toHaveLength(32);
  });

  it("falls back to a key only the launching process holds when the key store is unavailable", async () => {
    const brokenKeyStore: ISecretSafeKeyStore = {
      backend: SecretSafeKeyStoreBackend.LibSecret,
      readDataKey: async () => {
        throw new Error("no keyring");
      },
      writeDataKey: async () => undefined,
    };
    const issuedKey = await issueRunAnswerKeyAsync(RUN_ID, brokenKeyStore);
    expect(await resolveRunAnswerKeyAsync(RUN_ID, brokenKeyStore)).toBe(issuedKey);
    forgetRunAnswerKey(RUN_ID);
    expect(await resolveRunAnswerKeyAsync(RUN_ID, brokenKeyStore)).toBeNull();
  });
});

describe("respondToRunHandoverAsync", () => {
  it("refuses with the reason when the run is not waiting", async () => {
    expect((await respond({ action: UserHandoverAnswerActionEnum.Resume })).message).toBe(
      `No run ${RUN_ID} was launched from this machine's Muggle MCP.`,
    );
    runStore.records.set(RUN_ID, { id: RUN_ID, status: "passed" });
    expect((await respond({ action: UserHandoverAnswerActionEnum.Resume })).message).toBe(
      `Run ${RUN_ID} has ended (passed); there is nothing to answer.`,
    );
    runStore.records.set(RUN_ID, { id: RUN_ID, status: "running" });
    expect((await respond({ action: UserHandoverAnswerActionEnum.Resume })).message).toBe(
      `Run ${RUN_ID} is not waiting for the person.`,
    );
    storeWaitingRun({ state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed, answeredFrom: "window" });
    expect((await respond({ action: UserHandoverAnswerActionEnum.Stop })).message).toBe(
      "The handover at step 3 was already answered: Handover at step 3: Resumed in the Muggle Test window.",
    );
    storeWaitingRun({ handoverId: undefined });
    expect((await respond({ action: UserHandoverAnswerActionEnum.Resume })).message).toBe(
      "This Muggle Test runner cannot take answers from the chat; answer in the Muggle Test window.",
    );
  });

  it("refuses an empty, over-long or malformed message before writing anything", async () => {
    storeWaitingRun();
    expect((await respond({ action: UserHandoverAnswerActionEnum.Message, message: "  " })).isRefused).toBe(true);
    expect(
      (await respond({ action: UserHandoverAnswerActionEnum.Message, message: "x".repeat(1001) })).message,
    ).toContain("1001 characters");
    expect(
      (await respond({ action: UserHandoverAnswerActionEnum.Resume, message: "yes, submit it" })).message,
    ).toContain("Malformed answer");
    expect(fs.existsSync(path.join(tempDir, `${RUN_ID}_handover_answer`))).toBe(false);
  });

  it("refuses answers a wait does not take: a value to a handover, a message to a request", async () => {
    storeWaitingRun();
    expect((await respond({ action: UserHandoverAnswerActionEnum.Answer, value: "482913" })).message).toContain(
      "takes resume, stop or message",
    );
    storeWaitingRun({ inputRequest: { kind: InputRequestKindEnum.Confirmation, prompt: "Publish?" } });
    expect((await respond({ action: UserHandoverAnswerActionEnum.Message, message: "yes" })).isRefused).toBe(true);
  });

  it("refuses a value for an account, card or payment request, saying values never pass through the chat", async () => {
    for (const secretKind of [InputRequestKindEnum.Account, InputRequestKindEnum.PaymentCard, InputRequestKindEnum.PaymentConfirmation]) {
      storeWaitingRun({ inputRequest: { kind: secretKind, prompt: "Sign in", site: "x.com" } });
      for (const answer of [
        { action: UserHandoverAnswerActionEnum.Answer, value: "hunter2" },
        { action: UserHandoverAnswerActionEnum.Answer },
        { action: UserHandoverAnswerActionEnum.Resume },
        { action: UserHandoverAnswerActionEnum.Message, message: "my password is hunter2" },
      ]) {
        const refusal = await respond(answer);
        expect(refusal.isRefused).toBe(true);
        expect(refusal.message).toBe(
          `Step 3 asks for ${secretKind}, whose values never pass through the chat: the person gives them in Muggle Works' secret entry, whose link muggle-local-run-wait shows. This tool takes only stop for it.`,
        );
      }
    }
    expect(fs.existsSync(path.join(tempDir, `${RUN_ID}_handover_answer`))).toBe(false);
  });

  it("still takes a stop for a secret request", async () => {
    storeWaitingRun({ inputRequest: { kind: InputRequestKindEnum.Account, prompt: "Sign in", site: "x.com" } });
    const answering = respond({ action: UserHandoverAnswerActionEnum.Stop });
    await vi.waitFor(() => expect(readAnswerFile()).toEqual({ handoverId: HANDOVER_ID, action: "stop" }));
    storeWaitingRun({ state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.StoppedByPerson, answeredFrom: "agent", inputRequest: { kind: InputRequestKindEnum.Account, prompt: "Sign in" } });
    expect((await answering).message).toBe("Handover at step 3: Cancelled by the person");
  });

  it("writes a resume for the wait it names and reports Studio's confirmation", async () => {
    storeWaitingRun();
    const answering = respond({ action: UserHandoverAnswerActionEnum.Resume });
    await vi.waitFor(() => expect(readAnswerFile()).toEqual({ handoverId: HANDOVER_ID, action: "resume" }));
    storeWaitingRun({ state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed, answeredFrom: UserHandoverAnswerSourceEnum.Agent });
    expect(await answering).toEqual({ isRefused: false, message: "Handover at step 3: Resumed from the coding agent's chat" });
  });

  it("says when the window answered first", async () => {
    storeWaitingRun();
    const answering = respond({ action: UserHandoverAnswerActionEnum.Stop });
    await vi.waitFor(() => expect(readAnswerFile().action).toBe("stop"));
    storeWaitingRun({ state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed, answeredFrom: UserHandoverAnswerSourceEnum.Window });
    expect((await answering).message).toBe(
      "Already answered in the Muggle Test window: Handover at step 3: Resumed in the Muggle Test window",
    );
  });

  it("seals a message under the run's key with the wait bound, never writing its words", async () => {
    const answerKey = await issueRunAnswerKeyAsync(RUN_ID, createInMemoryKeyStore());
    storeWaitingRun();
    const answering = respond({ action: UserHandoverAnswerActionEnum.Message, message: "use the Free plan" });
    await vi.waitFor(() => expect(readAnswerFile().action).toBe("message"));
    const answerFileText = fs.readFileSync(path.join(tempDir, `${RUN_ID}_handover_answer`), "utf-8");
    expect(answerFileText).not.toContain("Free plan");
    const sealedText = readAnswerFile().sealedText as Parameters<typeof openSealedSecretValue>[0];
    expect(openSealedSecretValue(sealedText, answerKey, HANDOVER_ID)).toBe("use the Free plan");
    storeWaitingRun({ state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.Resumed, answeredFrom: "agent", withMessage: true });
    expect((await answering).message).toBe("Handover at step 3: Resumed from the coding agent's chat, with a message");
  });

  it("says the answer is delivered but unconfirmed when Studio does not confirm in time", async () => {
    storeWaitingRun();
    const answering = respondToRunHandoverAsync({
      runId: RUN_ID,
      action: UserHandoverAnswerActionEnum.Resume,
      tempDir: tempDir,
      formatOutcomeLine: formatUserHandoverLine,
      confirmTimeoutMs: 300,
    });
    expect((await answering).message).toBe(
      "Answer delivered; Studio has not confirmed it yet. Check the run with muggle-local-run-wait.",
    );
  });
});

describe("waitForRunEndOrWaitAsync", () => {
  it("returns at the run's end, at a new wait, and refuses an unknown run", async () => {
    expect((await waitForRunEndOrWaitAsync({ runId: RUN_ID })).runResult).toBeUndefined();
    runStore.records.set(RUN_ID, { id: RUN_ID, status: "passed" });
    expect((await waitForRunEndOrWaitAsync({ runId: RUN_ID })).runResult).toMatchObject({ status: "passed" });
    storeWaitingRun();
    expect((await waitForRunEndOrWaitAsync({ runId: RUN_ID })).runResult).toMatchObject({ status: "running" });
  });

  it("reports a run still running once its wait runs out", async () => {
    runStore.records.set(RUN_ID, { id: RUN_ID, status: "running" });
    expect(await waitForRunEndOrWaitAsync({ runId: RUN_ID, maxWaitMs: 0 })).toMatchObject({ isStillRunning: true });
  });
});

describe("secret entries", () => {
  it("names entries for kind and site, uniquely", () => {
    expect(buildSecretEntryName({ kind: SecretEntryKindEnum.Account, site: "mcpservers.org", existingNames: new Set() })).toBe(
      "account_mcpservers_org",
    );
    expect(
      buildSecretEntryName({
        kind: SecretEntryKindEnum.PaymentCard,
        site: "Shop.Test",
        existingNames: new Set(["payment_card_shop_test"]),
      }),
    ).toBe("payment_card_shop_test_2");
  });

  it("hints an identifier with its middle masked and a card by brand and last four", () => {
    expect(buildSecretEntryHint({ kind: SecretEntryKindEnum.Account, fieldValues: { identifier: "stan@muggle-ai.com" } })).toBe(
      "s•••@muggle-ai.com",
    );
    expect(buildSecretEntryHint({ kind: SecretEntryKindEnum.PaymentCard, fieldValues: { number: "4242 4242 4242 4242" } })).toBe(
      "Visa ••• 4242",
    );
  });

  it("saves an account as one safe entry, reads it back, and seals it again for a later run, metadata only outside", async () => {
    const keyStore = createInMemoryKeyStore();
    const { secretEntry, fieldValues } = await saveSecretEntryToSafeAsync({
      kind: SecretEntryKindEnum.Account,
      site: "mcpservers.org",
      fieldValues: { identifier: "stan@muggle-ai.com", password: "correct horse battery", authenticatorSecret: "", stray: "x" },
      keyStore: keyStore,
    });

    expect(secretEntry).toEqual({
      name: "account_mcpservers_org",
      kind: "account",
      site: "mcpservers.org",
      fieldNames: ["identifier", "password"],
      hint: "s•••@muggle-ai.com",
    });
    expect(fieldValues).toEqual({ identifier: "stan@muggle-ai.com", password: "correct horse battery" });
    expect(JSON.stringify(readSecretSafeIndex())).not.toContain("correct horse");
    expect(listSecretEntryMetadata()).toEqual([secretEntry]);
    expect(await readSecretEntryFieldValuesAsync({ entryName: "account_mcpservers_org", keyStore: keyStore })).toEqual({
      secretEntry: secretEntry,
      fieldValues: fieldValues,
    });

    const nextRunKey = randomBytes(32);
    const entryMetadata = await writeRunSecretEntriesFileAsync({ tempDir: tempDir, runId: "next-run", answerKey: nextRunKey, keyStore: keyStore });
    expect(entryMetadata).toEqual([secretEntry]);
    const entriesFile = JSON.parse(fs.readFileSync(path.join(tempDir, "next-run_secret_entries.json"), "utf-8"));
    expect(JSON.stringify(entriesFile)).not.toContain("correct horse");
    expect(
      openSealedSecretValue(entriesFile.entries[0].sealedFields.password, nextRunKey, "account_mcpservers_org:password"),
    ).toBe("correct horse battery");
  });

  it("refuses to read an entry the safe does not hold as an account or card", async () => {
    await expect(
      readSecretEntryFieldValuesAsync({ entryName: "account_missing", keyStore: createInMemoryKeyStore() }),
    ).rejects.toThrow("holds no account or card named account_missing");
  });

  it("removes a settled run's answer, entries and screenshots", async () => {
    for (const leftover of ["_handover_answer", "_secret_entries.json", `_handover_${HANDOVER_ID}.png`]) {
      fs.writeFileSync(path.join(tempDir, `${RUN_ID}${leftover}`), "x");
    }
    fs.writeFileSync(path.join(tempDir, "other-run_handover_answer"), "x");
    await cleanupRunInteractionAsync({ tempDir: tempDir, runId: RUN_ID });
    expect(fs.readdirSync(tempDir)).toEqual(["other-run_handover_answer"]);
  });
});

describe("createFirstRunWaitSignal", () => {
  const waitingHandover = { state: UserHandoverStateEnum.Waiting, instruction: "Act", stepNumber: 1, startedAt: "t" };

  it("returns the run at its first wait in interactive mode, passing every record on", async () => {
    const callListener = vi.fn();
    const firstRunWait = createFirstRunWaitSignal({ isInteractive: true, onUserHandover: callListener });
    const neverSettlingRun = new Promise<void>(() => undefined);
    const racing = firstRunWait.raceRunAsync(neverSettlingRun);
    firstRunWait.onUserHandover(waitingHandover, RUN_ID);
    expect(await racing).toBe(RUN_ID);
    expect(callListener).toHaveBeenCalledWith(waitingHandover, RUN_ID);
  });

  it("keeps blocking until the run ends when interactive mode is off", async () => {
    const firstRunWait = createFirstRunWaitSignal({ isInteractive: false, onUserHandover: undefined });
    firstRunWait.onUserHandover(waitingHandover, RUN_ID);
    expect(await firstRunWait.raceRunAsync(Promise.resolve())).toBeNull();
  });

  it("never opens the secret entry page or a form for an account request when interactive mode is off", async () => {
    const callListener = vi.fn();
    const firstRunWait = createFirstRunWaitSignal({ isInteractive: false, onUserHandover: callListener });
    const accountRequest = {
      ...waitingHandover,
      handoverId: HANDOVER_ID,
      inputRequest: { kind: InputRequestKindEnum.Account, prompt: "Your sign-in for app.example.com", site: "app.example.com" },
    };
    firstRunWait.onUserHandover(accountRequest, RUN_ID);
    expect(await firstRunWait.raceRunAsync(Promise.resolve())).toBeNull();
    // Whatever the signal set off at the wait has its turn before the check.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(callListener).toHaveBeenCalledWith(accountRequest, RUN_ID);
    expect(mockPresentInputRequestAsync).not.toHaveBeenCalled();
  });
});

describe("formatUserHandoverLine for answers and requests", () => {
  const endedHandover = { state: UserHandoverStateEnum.Ended, instruction: "Act", stepNumber: 4, startedAt: "t" };

  it("names the side that answered and never repeats a message", () => {
    expect(formatUserHandoverLine({ ...endedHandover, outcome: UserHandoverOutcomeEnum.StoppedByPerson, answeredFrom: UserHandoverAnswerSourceEnum.Agent })).toBe(
      "Handover at step 4: Stopped by the person from the coding agent's chat",
    );
    expect(formatUserHandoverLine({ ...endedHandover, outcome: UserHandoverOutcomeEnum.StoppedByPerson, answeredFrom: UserHandoverAnswerSourceEnum.Window })).toBe(
      "Handover at step 4: Stopped by the person in the Muggle Test window",
    );
  });

  it("shows a waiting request's prompt and content, its screenshot, and where to answer", () => {
    expect(
      formatUserHandoverLine({
        state: UserHandoverStateEnum.Waiting,
        instruction: "Publish?",
        stepNumber: 2,
        startedAt: "t",
        handoverId: HANDOVER_ID,
        screenshotPath: "C:/tmp/shot.png",
        inputRequest: { kind: InputRequestKindEnum.Confirmation, prompt: "Publish this post?", content: "Launch day!", destination: "x.com/muggle_ai" },
      }),
    ).toBe(
      "Waiting for your answer (confirmation): Publish this post? Content: Launch day!. Where: x.com/muggle_ai. Screenshot: C:/tmp/shot.png Muggle Works asks the person for the answer; muggle-local-run-wait shows how.",
    );
  });

  it("names a secret's entry by its metadata only", () => {
    expect(
      formatUserHandoverLine({
        ...endedHandover,
        outcome: UserHandoverOutcomeEnum.Resumed,
        answeredFrom: UserHandoverAnswerSourceEnum.Agent,
        inputRequest: { kind: InputRequestKindEnum.Account, prompt: "Sign in", site: "mcpservers.org" },
        secretEntry: { name: "account_mcpservers_org", kind: SecretEntryKindEnum.Account, site: "mcpservers.org", fieldNames: ["identifier", "password"], hint: "s•••@muggle-ai.com" },
      }),
    ).toBe(
      "Handover at step 4: Answered through Muggle Works: account for mcpservers.org (s•••@muggle-ai.com), entry account_mcpservers_org",
    );
  });
});
