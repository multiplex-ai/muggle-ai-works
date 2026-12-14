/**
 * Muggle Works rendering a run's input requests: the request view per kind, the host form that answers a confirmation
 * or text request, the chat fallback, and the local secret entry page that answers an account, card or payment request
 * with values sealed for the run and never shown to the agent.
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const homeDirState = vi.hoisted(() => ({ path: "" }));
const runStore = vi.hoisted(() => ({ records: new Map<string, unknown>() }));
const browserState = vi.hoisted(() => ({ openedUrls: [] as string[] }));

vi.mock("../shared/data-dir.js", () => ({ getDataDir: () => homeDirState.path }));
vi.mock("../mcp/local/services/run-result-storage-service.js", () => ({
  getRunResultStorageService: () => ({ getRunResult: (runId: string) => runStore.records.get(runId) }),
}));
vi.mock("../shared/open-browser.js", () => ({
  openBrowserUrl: async (options: { url: string }) => {
    browserState.openedUrls.push(options.url);
    return { opened: true };
  },
}));

import { HostFormActionEnum, type HostFormRequester, type IHostFormRequest } from "../shared/types.js";
import { InputRequestAnswerWayEnum } from "../mcp/local/services/input-request/input-request-types.js";
import { presentInputRequestAsync } from "../mcp/local/services/input-request/input-request-presentation.js";
import { buildInputRequestView } from "../mcp/local/services/input-request/input-request-view.js";
import { forgetRunAnswerKey, issueRunAnswerKeyAsync } from "../mcp/local/services/run-answer/run-answer-key.js";
import { saveSecretEntryToSafeAsync } from "../mcp/local/services/run-answer/run-secret-entries.js";
import { SECRET_ENTRY_TOKEN_HEADER } from "../mcp/local/services/secret-entry/secret-entry-constants.js";
import {
  getSecretSafeIndexPath,
  openSealedSecretValue,
  SecretSafeKeyStoreBackend,
  type ISealedSecretValue,
  type ISecretSafeKeyStore,
} from "../mcp/local/services/secret-safe/index.js";
import {
  InputRequestKindEnum,
  SecretEntryKindEnum,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
  type IInputRequest,
  type IRunUserHandover,
  type ISecretEntryMetadata,
} from "../mcp/local/services/studio-user-handover-types.js";
import { formatInputRequestReport } from "../mcp/tools/local/input-request-report.js";
import { formatUserHandoverLine } from "../mcp/tools/local/user-handover-line.js";
import type { IRunResult } from "../mcp/local/types/run-result-storage-types.js";

const RUN_ID = "0b6a8c3e-5d2f-4c1a-9e7b-2f4d6a8c0e1f";
const PASSWORD_SENTINEL = "sentinel-Pw7!never-in-the-chat";
const SECURITY_CODE_SENTINEL = "973";
let tempDir: string;
let handoverId: string;
let keyStore: ISecretSafeKeyStore;
let answerKey: Buffer;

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

function buildWaitingHandover(inputRequest: IInputRequest): IRunUserHandover {
  return {
    state: UserHandoverStateEnum.Waiting,
    instruction: inputRequest.prompt,
    stepNumber: 3,
    startedAt: "2026-12-12T10:00:00.000Z",
    handoverId: handoverId,
    screenshotPath: "C:/tmp/step-3.png",
    inputRequest: inputRequest,
  };
}

function storeRun(userHandover: IRunUserHandover, status = "running"): void {
  runStore.records.set(RUN_ID, { id: RUN_ID, status: status, userHandover: userHandover });
}

function readAnswerFile(): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(tempDir, `${RUN_ID}_handover_answer`), "utf-8")) as Record<string, unknown>;
}

function hasAnswerFile(): boolean {
  return fs.existsSync(path.join(tempDir, `${RUN_ID}_handover_answer`));
}

const present = (userHandover: IRunUserHandover, requestHostForm?: HostFormRequester) =>
  presentInputRequestAsync({
    runId: RUN_ID,
    userHandover: userHandover,
    tempDir: tempDir,
    requestHostForm: requestHostForm,
    formatOutcomeLine: formatUserHandoverLine,
    keyStore: keyStore,
    confirmTimeoutMs: 2_000,
  });

function postFromPage(entryUrl: string, routePath: string, requestBody: unknown): Promise<{ statusCode: number; body: string }> {
  const pageUrl = new URL(entryUrl);
  return new Promise((resolve, reject) => {
    const outgoing = http.request(
      {
        host: pageUrl.hostname,
        port: Number(pageUrl.port),
        method: "POST",
        path: routePath,
        agent: false,
        headers: {
          "Content-Type": "application/json",
          Origin: pageUrl.origin,
          [SECRET_ENTRY_TOKEN_HEADER]: pageUrl.hash.slice(1),
        },
      },
      (incoming) => {
        let body = "";
        incoming.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        incoming.on("end", () => resolve({ statusCode: incoming.statusCode ?? 0, body: body }));
      },
    );
    outgoing.on("error", reject);
    outgoing.end(JSON.stringify(requestBody));
  });
}

function getPage(entryUrl: string): Promise<string> {
  const pageUrl = new URL(entryUrl);
  return new Promise((resolve, reject) => {
    http
      .get({ host: pageUrl.hostname, port: Number(pageUrl.port), path: "/", agent: false }, (incoming) => {
        let body = "";
        incoming.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        incoming.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}

function openSealed(sealedValue: unknown): string {
  return openSealedSecretValue(sealedValue as ISealedSecretValue, answerKey, handoverId);
}

beforeEach(async () => {
  homeDirState.path = fs.mkdtempSync(path.join(os.tmpdir(), "muggle-input-request-"));
  tempDir = path.join(homeDirState.path, "temp");
  fs.mkdirSync(tempDir, { recursive: true });
  runStore.records.clear();
  browserState.openedUrls = [];
  handoverId = randomUUID();
  keyStore = createInMemoryKeyStore();
  answerKey = await issueRunAnswerKeyAsync(RUN_ID, keyStore);
});

afterEach(() => {
  forgetRunAnswerKey(RUN_ID);
  fs.rmSync(homeDirState.path, { recursive: true, force: true });
});

describe("buildInputRequestView", () => {
  const savedAccount: ISecretEntryMetadata = {
    name: "account_x_com",
    kind: SecretEntryKindEnum.Account,
    site: "x.com",
    fieldNames: ["identifier", "password"],
    hint: "s•••@muggle-ai.com",
  };
  const otherSiteAccount: ISecretEntryMetadata = { ...savedAccount, name: "account_y_com", site: "y.com" };
  const savedCard: ISecretEntryMetadata = {
    name: "payment_card_shop_test",
    kind: SecretEntryKindEnum.PaymentCard,
    site: "shop.test",
    fieldNames: ["number", "expiry", "cardholderName", "billingPostalCode"],
    hint: "Visa ••• 4242",
  };
  const savedEntries = [savedAccount, otherSiteAccount, savedCard];

  it("shows a confirmation's prompt, exact content, destination and screenshot, and asks no fields", () => {
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({
          kind: InputRequestKindEnum.Confirmation,
          prompt: "Publish this post?",
          content: "Launch day!",
          destination: "x.com/muggle_ai",
        }),
        savedEntries: savedEntries,
      }),
    ).toEqual({
      kind: "confirmation",
      stepNumber: 3,
      prompt: "Publish this post?",
      content: "Launch day!",
      destination: "x.com/muggle_ai",
      screenshotPath: "C:/tmp/step-3.png",
      fieldNames: [],
      savedEntries: [],
    });
  });

  it("shows a text request's prompt and where the code was sent", () => {
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({ kind: InputRequestKindEnum.Text, prompt: "Enter the code", destination: "+1 ••• 0101" }),
        savedEntries: savedEntries,
      }),
    ).toMatchObject({ kind: "text", prompt: "Enter the code", destination: "+1 ••• 0101", fieldNames: [], savedEntries: [] });
  });

  it("shows an account's fields and the saved accounts for that site only", () => {
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({ kind: InputRequestKindEnum.Account, prompt: "Sign in to X", site: "X.com" }),
        savedEntries: savedEntries,
      }),
    ).toMatchObject({
      kind: "account",
      site: "X.com",
      fieldNames: ["identifier", "password", "authenticatorSecret"],
      savedEntries: [savedAccount],
    });
  });

  it("shows a card's fields and the saved cards for that site", () => {
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({ kind: InputRequestKindEnum.PaymentCard, prompt: "Add a card", site: "shop.test" }),
        savedEntries: savedEntries,
      }),
    ).toMatchObject({
      kind: "payment_card",
      fieldNames: ["number", "expiry", "cardholderName", "billingPostalCode"],
      savedEntries: [savedCard],
    });
  });

  it("shows a payment's amount, payee and card hint, asking only the security code", () => {
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({
          kind: InputRequestKindEnum.PaymentConfirmation,
          prompt: "Pay for the order?",
          content: "$42.00",
          destination: "Shop Test Inc.",
          entryName: "payment_card_shop_test",
        }),
        savedEntries: savedEntries,
      }),
    ).toMatchObject({
      kind: "payment_confirmation",
      content: "$42.00",
      destination: "Shop Test Inc.",
      cardHint: "Visa ••• 4242",
      cardSecurityCodeLength: 3,
      fieldNames: ["securityCode"],
      savedEntries: [],
    });
  });

  it.each([
    { cardHint: "Amex ••• 0005", expectedLength: 4 },
    { cardHint: "Visa ••• 4242", expectedLength: 3 },
    { cardHint: "Card ••• 1234", expectedLength: 3 },
  ])("asks a $expectedLength-digit security code for a payment with $cardHint", ({ cardHint, expectedLength }) => {
    const paymentCard: ISecretEntryMetadata = { ...savedCard, name: "payment_card_pay_test", hint: cardHint };
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({
          kind: InputRequestKindEnum.PaymentConfirmation,
          prompt: "Pay?",
          entryName: "payment_card_pay_test",
        }),
        savedEntries: [paymentCard],
      }).cardSecurityCodeLength,
    ).toBe(expectedLength);
  });

  it("asks a 3-digit security code for a payment naming no saved card", () => {
    expect(
      buildInputRequestView({
        userHandover: buildWaitingHandover({ kind: InputRequestKindEnum.PaymentConfirmation, prompt: "Pay?" }),
        savedEntries: savedEntries,
      }).cardSecurityCodeLength,
    ).toBe(3);
  });
});

describe("a confirmation or text request in the host's form", () => {
  const confirmationRequest: IInputRequest = {
    kind: InputRequestKindEnum.Confirmation,
    prompt: "Publish this post?",
    content: "Launch day!",
    destination: "x.com/muggle_ai",
  };

  function confirmWhenAnswered(outcome: UserHandoverOutcomeEnum, inputRequest: IInputRequest): void {
    void vi.waitFor(() => expect(hasAnswerFile()).toBe(true), { timeout: 2_000 }).then(() =>
      storeRun({
        ...buildWaitingHandover(inputRequest),
        state: UserHandoverStateEnum.Ended,
        outcome: outcome,
        answeredFrom: "agent" as IRunUserHandover["answeredFrom"],
      }),
    );
  }

  it("shows the prompt, content and destination, writes a resume on accept and reports Studio's outcome", async () => {
    const userHandover = buildWaitingHandover(confirmationRequest);
    storeRun(userHandover);
    const shownForms: IHostFormRequest[] = [];
    const requestHostForm: HostFormRequester = async (hostForm) => {
      shownForms.push(hostForm);
      return { action: HostFormActionEnum.Accept, textValues: {} };
    };
    confirmWhenAnswered(UserHandoverOutcomeEnum.Resumed, confirmationRequest);

    const presentation = await present(userHandover, requestHostForm);

    expect(shownForms[0].message).toBe(
      "Publish this post?\n\nContent: Launch day!\n\nWhere: x.com/muggle_ai\n\nAccept to confirm. Decline to cancel; the run stops.",
    );
    expect(shownForms[0].textFields).toEqual({});
    expect(readAnswerFile()).toEqual({ handoverId: handoverId, action: "resume" });
    expect(presentation).toMatchObject({
      answerWay: InputRequestAnswerWayEnum.HostForm,
      outcomeLine: "Handover at step 3: Answered through Muggle Works",
    });
  });

  it("writes a stop when the person declines or dismisses the form", async () => {
    for (const closingAction of [HostFormActionEnum.Decline, HostFormActionEnum.Cancel]) {
      fs.rmSync(path.join(tempDir, `${RUN_ID}_handover_answer`), { force: true });
      const userHandover = buildWaitingHandover(confirmationRequest);
      storeRun(userHandover);
      confirmWhenAnswered(UserHandoverOutcomeEnum.StoppedByPerson, confirmationRequest);
      const presentation = await present(userHandover, async () => ({ action: closingAction, textValues: {} }));
      expect(readAnswerFile()).toEqual({ handoverId: handoverId, action: "stop" });
      expect(presentation.outcomeLine).toBe("Handover at step 3: Cancelled by the person");
    }
  });

  it("answers a text request with the value sealed under the run's key, the wait bound", async () => {
    const textRequest: IInputRequest = { kind: InputRequestKindEnum.Text, prompt: "Enter the code", destination: "+1 ••• 0101" };
    const userHandover = buildWaitingHandover(textRequest);
    storeRun(userHandover);
    const shownForms: IHostFormRequest[] = [];
    confirmWhenAnswered(UserHandoverOutcomeEnum.Resumed, textRequest);

    await present(userHandover, async (hostForm) => {
      shownForms.push(hostForm);
      return { action: HostFormActionEnum.Accept, textValues: { value: "482913" } };
    });

    expect(shownForms[0].message).toBe("Enter the code\n\nSent to: +1 ••• 0101");
    expect(Object.keys(shownForms[0].textFields)).toEqual(["value"]);
    const answerFile = readAnswerFile();
    expect(answerFile.action).toBe("answer");
    expect(JSON.stringify(answerFile)).not.toContain("482913");
    expect(openSealed(answerFile.sealedText)).toBe("482913");
  });

  it("falls back to the chat, writing nothing, when the host fails to show the form", async () => {
    const userHandover = buildWaitingHandover(confirmationRequest);
    storeRun(userHandover);
    const presentation = await present(userHandover, async () => {
      throw new Error("elicitation timed out");
    });
    expect(presentation.answerWay).toBe(InputRequestAnswerWayEnum.Chat);
    expect(hasAnswerFile()).toBe(false);
  });
});

describe("a confirmation or text request without a host form", () => {
  it("returns a chat-ready request: the prompt word for word, content, destination, screenshot and the respond tool", async () => {
    const userHandover = buildWaitingHandover({
      kind: InputRequestKindEnum.Confirmation,
      prompt: "Publish this post?",
      content: "Launch day!",
      destination: "x.com/muggle_ai",
    });
    const runResult = { id: RUN_ID, status: "running", userHandover: userHandover } as IRunResult;
    runStore.records.set(RUN_ID, runResult);

    const presentation = await present(userHandover);

    expect(presentation.answerWay).toBe(InputRequestAnswerWayEnum.Chat);
    expect(hasAnswerFile()).toBe(false);
    expect(formatInputRequestReport({ runResult: runResult, presentation: presentation })).toBe(
      [
        "## Local run waiting for the person's answer",
        "",
        `**Run ID:** ${RUN_ID}`,
        "**Status:** running",
        "**Step 3 asks (confirmation):** Publish this post?",
        "**Content:** Launch day!",
        "**Where:** x.com/muggle_ai",
        "**Screenshot:** C:/tmp/step-3.png",
        "",
        "Ask the person in this chat: show the prompt word for word, with the content and where it goes, and the screenshot. Only on their explicit answer in this chat to this request, call muggle-local-run-handover-respond with action resume for a yes or stop for a no.",
        "Then call muggle-local-run-wait with this runId.",
      ].join("\n"),
    );
  });
});

describe("an account, card or payment request in Works' secret entry", () => {
  it("saves a submitted account to the safe and answers with its metadata and its values sealed for the run", async () => {
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.Account, prompt: "Sign in to X", site: "x.com" });
    const runResult = { id: RUN_ID, status: "running", userHandover: userHandover } as IRunResult;
    runStore.records.set(RUN_ID, runResult);

    const presentation = await present(userHandover);
    const entryUrl = presentation.entryUrl as string;
    expect(presentation).toMatchObject({ answerWay: InputRequestAnswerWayEnum.SecretEntry, isBrowserOpened: true });
    expect(browserState.openedUrls).toEqual([entryUrl]);
    expect(await getPage(entryUrl)).toContain("Sign-in identifier");

    const incompleteReply = await postFromPage(entryUrl, "/submit", {
      fields: [
        { name: "identifier", value: "stan@muggle-ai.com" },
        { name: "password", value: "" },
        { name: "authenticatorSecret", value: "" },
      ],
    });
    expect(JSON.parse(incompleteReply.body)).toMatchObject({ status: "incomplete" });
    expect(hasAnswerFile()).toBe(false);

    const completeReply = await postFromPage(entryUrl, "/submit", {
      fields: [
        { name: "identifier", value: "stan@muggle-ai.com" },
        { name: "password", value: PASSWORD_SENTINEL },
        { name: "authenticatorSecret", value: "" },
      ],
    });
    expect(JSON.parse(completeReply.body)).toMatchObject({ status: "created" });

    const answerFile = readAnswerFile();
    const savedEntry = {
      name: "account_x_com",
      kind: "account",
      site: "x.com",
      fieldNames: ["identifier", "password"],
      hint: "s•••@muggle-ai.com",
    };
    expect(answerFile).toMatchObject({ handoverId: handoverId, action: "answer", secretEntry: savedEntry });
    expect(answerFile.sealedText).toBeUndefined();
    expect(JSON.parse(openSealed(answerFile.sealedFieldValues))).toEqual({
      identifier: "stan@muggle-ai.com",
      password: PASSWORD_SENTINEL,
    });
    expect(() =>
      openSealedSecretValue(answerFile.sealedFieldValues as ISealedSecretValue, answerKey, "another-wait"),
    ).toThrow();
    expect(fs.readFileSync(path.join(tempDir, `${RUN_ID}_handover_answer`), "utf-8")).not.toContain(PASSWORD_SENTINEL);
    expect(fs.readFileSync(getSecretSafeIndexPath(), "utf-8")).toContain("account_x_com");
    expect(fs.readFileSync(getSecretSafeIndexPath(), "utf-8")).not.toContain(PASSWORD_SENTINEL);

    const agentReport = formatInputRequestReport({ runResult: runResult, presentation: presentation });
    expect(agentReport).toContain(entryUrl);
    expect(agentReport).toContain("**Fields:** identifier, password, authenticatorSecret");
    expect(agentReport).toContain("Never ask for them in this chat");
    expect(agentReport).not.toContain(PASSWORD_SENTINEL);
  });

  it("answers with a saved entry the person picks, offering saved entries by hint only", async () => {
    await saveSecretEntryToSafeAsync({
      kind: SecretEntryKindEnum.PaymentCard,
      site: "shop.test",
      fieldValues: { number: "4242424242424242", expiry: "08/29", cardholderName: "Stan", billingPostalCode: "94107" },
      keyStore: keyStore,
    });
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.PaymentCard, prompt: "Add a card", site: "shop.test" });
    storeRun(userHandover);

    const presentation = await present(userHandover);
    const entryUrl = presentation.entryUrl as string;
    expect(presentation.view.savedEntries.map((savedEntry) => savedEntry.hint)).toEqual(["Visa ••• 4242"]);
    const pageHtml = await getPage(entryUrl);
    expect(pageHtml).toContain("Use Visa ••• 4242");
    expect(pageHtml).not.toContain("4242424242424242");

    expect((await postFromPage(entryUrl, "/pick", { entryName: "account_elsewhere" })).statusCode).toBe(400);
    expect((await postFromPage(entryUrl, "/pick", { entryName: "payment_card_shop_test" })).statusCode).toBe(200);

    const answerFile = readAnswerFile();
    expect(answerFile).toMatchObject({
      action: "answer",
      secretEntry: { name: "payment_card_shop_test", kind: "payment_card", site: "shop.test", hint: "Visa ••• 4242" },
    });
    expect(JSON.parse(openSealed(answerFile.sealedFieldValues))).toEqual({
      number: "4242424242424242",
      expiry: "08/29",
      cardholderName: "Stan",
      billingPostalCode: "94107",
    });
  });

  it("answers a payment with the security code sealed for the run, never saving it", async () => {
    await saveSecretEntryToSafeAsync({
      kind: SecretEntryKindEnum.PaymentCard,
      site: "shop.test",
      fieldValues: { number: "4242424242424242", expiry: "08/29", cardholderName: "Stan", billingPostalCode: "94107" },
      keyStore: keyStore,
    });
    const safeIndexBefore = fs.readFileSync(getSecretSafeIndexPath(), "utf-8");
    const userHandover = buildWaitingHandover({
      kind: InputRequestKindEnum.PaymentConfirmation,
      prompt: "Pay for the order?",
      content: "$42.00",
      destination: "Shop Test Inc.",
      entryName: "payment_card_shop_test",
    });
    storeRun(userHandover);

    const presentation = await present(userHandover);
    const entryUrl = presentation.entryUrl as string;
    const pageHtml = await getPage(entryUrl);
    for (const shownDetail of ["$42.00", "Shop Test Inc.", "Visa ••• 4242", "Security code"]) {
      expect(pageHtml).toContain(shownDetail);
    }
    expect(pageHtml).not.toContain('id="saved-entries"');

    const reply = await postFromPage(entryUrl, "/submit", { fields: [{ name: "securityCode", value: SECURITY_CODE_SENTINEL }] });
    expect(JSON.parse(reply.body)).toMatchObject({ status: "created" });

    const answerFile = readAnswerFile();
    expect(answerFile).toMatchObject({ handoverId: handoverId, action: "answer" });
    expect(answerFile.secretEntry).toBeUndefined();
    expect(answerFile.sealedFieldValues).toBeUndefined();
    expect(openSealed(answerFile.sealedText)).toBe(SECURITY_CODE_SENTINEL);
    expect(fs.readFileSync(getSecretSafeIndexPath(), "utf-8")).toBe(safeIndexBefore);
  });

  it("stores a card typed with display spacing in its canonical shape and seals that shape for the run", async () => {
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.PaymentCard, prompt: "Add a card", site: "shop.test" });
    storeRun(userHandover);
    const presentation = await present(userHandover);
    const entryUrl = presentation.entryUrl as string;

    const reply = await postFromPage(entryUrl, "/submit", {
      fields: [
        { name: "number", value: "4242 4242 4242 4242" },
        { name: "expiry", value: "8/29" },
        { name: "cardholderName", value: "Stan" },
        { name: "billingPostalCode", value: " 94107 " },
      ],
    });
    expect(JSON.parse(reply.body)).toMatchObject({ status: "created" });
    expect(JSON.parse(openSealed(readAnswerFile().sealedFieldValues))).toEqual({
      number: "4242424242424242",
      expiry: "08/29",
      cardholderName: "Stan",
      billingPostalCode: "94107",
    });
  });

  it("refuses a card whose values fail their formats, field by field, saving nothing", async () => {
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.PaymentCard, prompt: "Add a card", site: "shop.test" });
    storeRun(userHandover);
    const presentation = await present(userHandover);

    const reply = await postFromPage(presentation.entryUrl as string, "/submit", {
      fields: [
        { name: "number", value: "4242 4242 4242 4241" },
        { name: "expiry", value: "13/29" },
        { name: "cardholderName", value: "Stan" },
        { name: "billingPostalCode", value: "94107!" },
      ],
    });
    expect(JSON.parse(reply.body)).toMatchObject({
      status: "incomplete",
      fields: expect.arrayContaining([
        { name: "number", outcome: "failed", error: "This card number is not valid. Check the digits." },
        { name: "expiry", outcome: "failed", error: "The month must be 01 to 12." },
        { name: "billingPostalCode", outcome: "failed", error: "Use 3 to 10 letters, digits, spaces or hyphens." },
      ]),
    });
    expect(hasAnswerFile()).toBe(false);
    expect(fs.existsSync(getSecretSafeIndexPath())).toBe(false);
  });

  it("refuses a security code that does not fit the payment's card, then takes one that does", async () => {
    await saveSecretEntryToSafeAsync({
      kind: SecretEntryKindEnum.PaymentCard,
      site: "shop.test",
      fieldValues: { number: "378282246310005", expiry: "08/29", cardholderName: "Stan", billingPostalCode: "94107" },
      keyStore: keyStore,
    });
    const userHandover = buildWaitingHandover({
      kind: InputRequestKindEnum.PaymentConfirmation,
      prompt: "Pay for the order?",
      entryName: "payment_card_shop_test",
    });
    storeRun(userHandover);
    const presentation = await present(userHandover);
    const entryUrl = presentation.entryUrl as string;
    expect(await getPage(entryUrl)).toContain('data-security-code-length="4"');

    const shortReply = await postFromPage(entryUrl, "/submit", { fields: [{ name: "securityCode", value: "973" }] });
    expect(JSON.parse(shortReply.body)).toMatchObject({
      status: "incomplete",
      fields: [{ name: "securityCode", outcome: "failed", error: "Enter the 4-digit security code." }],
    });
    expect(hasAnswerFile()).toBe(false);

    const fittingReply = await postFromPage(entryUrl, "/submit", { fields: [{ name: "securityCode", value: "9731" }] });
    expect(JSON.parse(fittingReply.body)).toMatchObject({ status: "created" });
    expect(openSealed(readAnswerFile().sealedText)).toBe("9731");
  });

  it("refuses a sign-in identifier with an @ that is not an email address", async () => {
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.Account, prompt: "Sign in to X", site: "x.com" });
    storeRun(userHandover);
    const presentation = await present(userHandover);

    const reply = await postFromPage(presentation.entryUrl as string, "/submit", {
      fields: [
        { name: "identifier", value: "stan@muggle" },
        { name: "password", value: PASSWORD_SENTINEL },
      ],
    });
    expect(JSON.parse(reply.body)).toMatchObject({
      status: "incomplete",
      fields: [{ name: "identifier", outcome: "failed", error: "Enter a valid email address." }],
    });
    expect(hasAnswerFile()).toBe(false);
  });

  it("stops the run when the person cancels, and hands back the same page while it is open", async () => {
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.Account, prompt: "Sign in to X", site: "x.com" });
    storeRun(userHandover);

    const firstPresentation = await present(userHandover);
    const secondPresentation = await present(userHandover);
    expect(secondPresentation.entryUrl).toBe(firstPresentation.entryUrl);
    expect(browserState.openedUrls).toHaveLength(1);

    await postFromPage(firstPresentation.entryUrl as string, "/cancel", {});
    await vi.waitFor(() => expect(readAnswerFile()).toEqual({ handoverId: handoverId, action: "stop" }));
  });

  it("closes the page without answering once the wait ends", async () => {
    const userHandover = buildWaitingHandover({ kind: InputRequestKindEnum.Account, prompt: "Sign in to X", site: "x.com" });
    storeRun(userHandover);
    const presentation = await present(userHandover);

    storeRun({ ...userHandover, state: UserHandoverStateEnum.Ended, outcome: UserHandoverOutcomeEnum.TimedOut });
    await vi.waitFor(() => expect(getPage(presentation.entryUrl as string)).rejects.toThrow(), {
      timeout: 3_000,
    });
    expect(hasAnswerFile()).toBe(false);
  });
});
