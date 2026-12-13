import { randomBytes, timingSafeEqual } from "node:crypto";
import * as http from "node:http";
import type { AddressInfo } from "node:net";

import { buildSecretEntryCsp } from "./render-secret-entry-html.js";
import {
  SECRET_ENTRY_BIND_HOST,
  SECRET_ENTRY_CANCEL_PATH,
  SECRET_ENTRY_CSP_NONCE_BYTE_LENGTH,
  SECRET_ENTRY_MAX_BODY_BYTES,
  SECRET_ENTRY_NOT_STORED_ERROR,
  SECRET_ENTRY_PICK_PATH,
  SECRET_ENTRY_RESPONSE_HEADERS,
  SECRET_ENTRY_STORE_FAILED_ERROR,
  SECRET_ENTRY_SUBMIT_PATH,
  SECRET_ENTRY_TOKEN_BYTE_LENGTH,
  SECRET_ENTRY_TOKEN_HEADER,
} from "./secret-entry-constants.js";
import {
  SecretEntryFieldOutcome,
  SecretEntryStatus,
  SecretEntrySubmitStatus,
  type ISecretEntryFieldResult,
  type ISecretEntryServer,
  type ISecretEntryServerOptions,
  type ISecretEntryServerOutcome,
  type ISecretEntrySubmittedField,
} from "./secret-entry-types.js";

/**
 * Whether a presented token matches the expected one, compared in constant time.
 * @param presentedToken - Token from the request header; absent when the header is missing.
 * @param expectedToken - The server's token.
 * @returns True only for an exact match.
 */
export function isSecretEntryTokenValid(presentedToken: string | undefined, expectedToken: string): boolean {
  if (presentedToken === undefined) {
    return false;
  }
  const presentedBytes = Buffer.from(presentedToken, "utf8");
  const expectedBytes = Buffer.from(expectedToken, "utf8");
  return presentedBytes.length === expectedBytes.length && timingSafeEqual(presentedBytes, expectedBytes);
}

/**
 * Start the one-shot entry server on 127.0.0.1 and a random free port. It serves the page, accepts submits (and, when
 * the caller takes them, picks of a saved entry) that carry the token from its own origin, keeps serving after a
 * partial failure so failed fields can be resubmitted, and stops itself once the outcome settles; every request after
 * that answers 410.
 * @param options - Field names, page renderer, field storer and timeout.
 * @returns The running server.
 */
export async function startSecretEntryServer(options: ISecretEntryServerOptions): Promise<ISecretEntryServer> {
  const token = randomBytes(SECRET_ENTRY_TOKEN_BYTE_LENGTH).toString("base64url");
  const fieldResultsByName = new Map<string, ISecretEntryFieldResult>();
  let isSettled = false;
  let isStoring = false;
  let resolveOutcome: (outcome: ISecretEntryServerOutcome) => void = () => undefined;
  const outcome = new Promise<ISecretEntryServerOutcome>((resolve) => {
    resolveOutcome = resolve;
  });

  const server = http.createServer((request, response) => {
    void routeRequest(request, response);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, SECRET_ENTRY_BIND_HOST, () => resolve());
  });
  const port = (server.address() as AddressInfo).port;
  const ownOrigin = `http://${SECRET_ENTRY_BIND_HOST}:${port}`;
  const ownHost = `${SECRET_ENTRY_BIND_HOST}:${port}`;
  const serverClosed = new Promise<void>((resolve) => server.once("close", () => resolve()));
  const timeoutTimer = setTimeout(() => settle(SecretEntryStatus.TimedOut), options.timeoutMs);

  function isStored(fieldName: string): boolean {
    const fieldResult = fieldResultsByName.get(fieldName);
    return fieldResult !== undefined && fieldResult.outcome !== SecretEntryFieldOutcome.Failed;
  }

  function settle(requestedStatus: SecretEntryStatus): void {
    if (isSettled) {
      return;
    }
    isSettled = true;
    clearTimeout(timeoutTimer);
    const hasAttempted = fieldResultsByName.size > 0;
    // Once something was stored or tried, a cancel or timeout reports per-field outcomes as failed, not a bare cancel.
    const settledStatus =
      requestedStatus !== SecretEntryStatus.Created && hasAttempted ? SecretEntryStatus.Failed : requestedStatus;
    resolveOutcome({
      status: settledStatus,
      fields: hasAttempted ? options.fieldNames.map(toSettledFieldResult) : [],
    });
    server.close();
    server.closeIdleConnections();
  }

  function toSettledFieldResult(fieldName: string): ISecretEntryFieldResult {
    return (
      fieldResultsByName.get(fieldName) ?? {
        name: fieldName,
        outcome: SecretEntryFieldOutcome.Failed,
        error: SECRET_ENTRY_NOT_STORED_ERROR,
      }
    );
  }

  async function routeRequest(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    if (isSettled) {
      return sendJson(response, 410, { message: "This entry has closed." });
    }
    // A Host other than our own means a rebound DNS name is reaching the loopback port.
    if (request.headers.host !== ownHost) {
      return sendJson(response, 403, { message: "Wrong host." });
    }
    const requestPath = new URL(request.url ?? "/", ownOrigin).pathname;

    if (request.method === "GET" && requestPath === "/") {
      const cspNonce = randomBytes(SECRET_ENTRY_CSP_NONCE_BYTE_LENGTH).toString("base64");
      response.writeHead(200, {
        ...SECRET_ENTRY_RESPONSE_HEADERS,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": buildSecretEntryCsp(cspNonce),
      });
      response.end(options.renderPage(cspNonce));
      return;
    }

    const knownPostPaths = [SECRET_ENTRY_SUBMIT_PATH, SECRET_ENTRY_CANCEL_PATH, ...(options.pickSavedEntry ? [SECRET_ENTRY_PICK_PATH] : [])];
    const isKnownPost = request.method === "POST" && knownPostPaths.includes(requestPath);
    if (!isKnownPost) {
      return sendJson(response, 404, { message: "Not found." });
    }
    if (request.headers.origin !== ownOrigin) {
      return sendJson(response, 403, { message: "Wrong origin." });
    }
    const presentedToken = request.headers[SECRET_ENTRY_TOKEN_HEADER];
    if (!isSecretEntryTokenValid(typeof presentedToken === "string" ? presentedToken : undefined, token)) {
      return sendJson(response, 401, { message: "Missing or wrong entry token." });
    }

    if (requestPath === SECRET_ENTRY_CANCEL_PATH) {
      sendJson(response, 200, { status: SecretEntryStatus.Cancelled });
      settle(SecretEntryStatus.Cancelled);
      return;
    }
    if (requestPath === SECRET_ENTRY_PICK_PATH && options.pickSavedEntry) {
      await handlePick(request, response, options.pickSavedEntry);
      return;
    }
    await handleSubmit(request, response);
  }

  async function handlePick(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    pickSavedEntry: (entryName: string) => Promise<boolean>,
  ): Promise<void> {
    if (isStoring) {
      return sendJson(response, 409, { message: "A save is already in progress." });
    }
    let pickedEntryName: unknown;
    try {
      pickedEntryName = (JSON.parse(await readRequestBody(request)) as { entryName?: unknown } | null)?.entryName;
    } catch {
      return sendJson(response, 400, { message: "Body is not JSON." });
    }
    if (typeof pickedEntryName !== "string" || pickedEntryName === "") {
      return sendJson(response, 400, { message: "Body names no saved entry." });
    }
    isStoring = true;
    let isPickTaken: boolean;
    try {
      isPickTaken = await pickSavedEntry(pickedEntryName);
    } catch {
      isPickTaken = false;
    } finally {
      isStoring = false;
    }
    if (isSettled) {
      return sendJson(response, 410, { message: "This entry closed while saving." });
    }
    if (!isPickTaken) {
      return sendJson(response, 400, { message: "That saved entry could not be used." });
    }
    sendJson(response, 200, { status: SecretEntrySubmitStatus.Created, fields: [] });
    settle(SecretEntryStatus.Created);
  }

  async function handleSubmit(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    if (isStoring) {
      return sendJson(response, 409, { message: "A save is already in progress." });
    }
    let submittedFields: ISecretEntrySubmittedField[];
    try {
      submittedFields = parseSubmittedFields(await readRequestBody(request), options.fieldNames);
    } catch (error) {
      return sendJson(response, 400, { message: error instanceof Error ? error.message : "Bad request." });
    }
    const pendingFields = submittedFields.filter((submittedField) => !isStored(submittedField.name));
    if (pendingFields.length === 0) {
      return sendJson(response, 400, { message: "Nothing left to save." });
    }

    isStoring = true;
    let storedResults: ISecretEntryFieldResult[];
    try {
      storedResults = await options.storeFields(pendingFields);
    } catch {
      storedResults = pendingFields.map((pendingField) => ({
        name: pendingField.name,
        outcome: SecretEntryFieldOutcome.Failed,
        error: SECRET_ENTRY_STORE_FAILED_ERROR,
      }));
    } finally {
      isStoring = false;
    }
    if (isSettled) {
      return sendJson(response, 410, { message: "This entry closed while saving." });
    }
    for (const storedResult of storedResults) {
      fieldResultsByName.set(storedResult.name, storedResult);
    }

    const isComplete = options.fieldNames.every(isStored);
    sendJson(response, 200, {
      status: isComplete ? SecretEntrySubmitStatus.Created : SecretEntrySubmitStatus.Incomplete,
      fields: options.fieldNames
        .map((fieldName) => fieldResultsByName.get(fieldName))
        .filter((fieldResult): fieldResult is ISecretEntryFieldResult => fieldResult !== undefined)
        .map((fieldResult) => ({ name: fieldResult.name, outcome: fieldResult.outcome, error: fieldResult.error })),
    });
    if (isComplete) {
      settle(SecretEntryStatus.Created);
    }
  }

  return {
    entryUrl: `${ownOrigin}/#${token}`,
    displayUrl: `${ownOrigin}/`,
    port: port,
    outcome: outcome,
    stop: async () => {
      settle(SecretEntryStatus.Cancelled);
      server.closeAllConnections();
      await serverClosed;
    },
  };
}

function sendJson(response: http.ServerResponse, statusCode: number, body: unknown): void {
  response.writeHead(statusCode, { ...SECRET_ENTRY_RESPONSE_HEADERS, "Content-Type": "application/json" });
  response.end(JSON.stringify(body));
}

function readRequestBody(request: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let byteCount = 0;
    request.on("data", (chunk: Buffer) => {
      byteCount += chunk.length;
      if (byteCount > SECRET_ENTRY_MAX_BODY_BYTES) {
        reject(new Error("Request body too large."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

/**
 * Parse the submit body. Error messages name fields, never values.
 * @throws Error for a malformed body, an unknown or repeated field, or a non-string part.
 */
function parseSubmittedFields(requestBody: string, fieldNames: string[]): ISecretEntrySubmittedField[] {
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(requestBody);
  } catch {
    throw new Error("Body is not JSON.");
  }
  const submittedList = (parsedBody as { fields?: unknown } | null)?.fields;
  if (!Array.isArray(submittedList)) {
    throw new Error("Body has no fields list.");
  }
  const seenNames = new Set<string>();
  return submittedList.map((submittedEntry: unknown) => {
    const candidate = (submittedEntry ?? {}) as Record<string, unknown>;
    const fieldName = candidate.name;
    if (typeof fieldName !== "string" || !fieldNames.includes(fieldName)) {
      throw new Error("Body names a field this entry did not ask for.");
    }
    if (seenNames.has(fieldName)) {
      throw new Error(`Field ${fieldName} appears twice.`);
    }
    seenNames.add(fieldName);
    for (const partName of ["value", "filePath", "fileKey"]) {
      if (candidate[partName] !== undefined && typeof candidate[partName] !== "string") {
        throw new Error(`Field ${fieldName} has a non-text ${partName}.`);
      }
    }
    return {
      name: fieldName,
      value: candidate.value as string | undefined,
      filePath: candidate.filePath as string | undefined,
      fileKey: candidate.fileKey as string | undefined,
    };
  });
}
