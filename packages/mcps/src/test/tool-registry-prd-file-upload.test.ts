import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
  getDashboardBaseUrl: () => "https://dashboard.test/muggleTestV0/dashboard/projects",
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

vi.mock("../mcp/e2e/upstream-client.js", () => ({ getPromptServiceClient: () => ({ execute: vi.fn() }) }));

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import { getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";
import type { IUpstreamCall } from "../mcp/e2e/types.js";

const PROJECT_ID = "5365f324-5c5f-4adf-b702-11f457b29b04";
const PRD_UPLOAD_PATH = "/v1/protected/muggle-test/workflow/use-case/prd-file-upload";
const PRD_MARKDOWN = "# PRD: Checkout\n\nAs a shopper, I want to pay by card.\n";

let prdDir: string;

const mapValidatedUpload = (toolInput: unknown): IUpstreamCall => {
  const uploadTool = getQaToolByName("muggle-remote-prd-file-upload")!;
  return uploadTool.mapToUpstream(uploadTool.inputSchema.parse(toolInput));
};

const writePrdFile = (fileName: string, fileContent: string | Buffer): string => {
  const prdFilePath = path.join(prdDir, fileName);
  fs.writeFileSync(prdFilePath, fileContent);
  return prdFilePath;
};

beforeAll(() => {
  prdDir = fs.mkdtempSync(path.join(os.tmpdir(), "prd-upload-"));
});

afterAll(() => {
  fs.rmSync(prdDir, { recursive: true, force: true });
});

describe("muggle-remote-prd-file-upload", () => {
  it("reads a Markdown PRD from disk and sends its exact bytes with the project named", () => {
    const prdFilePath = writePrdFile("checkout-prd.md", PRD_MARKDOWN);

    const upstreamCall = mapValidatedUpload({ projectId: PROJECT_ID, filePath: prdFilePath });

    expect(upstreamCall.method).toBe("POST");
    expect(upstreamCall.path).toBe(PRD_UPLOAD_PATH);
    expect(upstreamCall.multipartFormData?.textFields).toEqual({ projectId: PROJECT_ID });
    expect(upstreamCall.multipartFormData?.files).toEqual([
      {
        fieldName: "file",
        fileName: "checkout-prd.md",
        contentType: "text/markdown",
        fileBase64: Buffer.from(PRD_MARKDOWN).toString("base64"),
      },
    ]);
  });

  it("stores a file read from disk under the fileName passed", () => {
    const prdFilePath = writePrdFile("notes.txt", PRD_MARKDOWN);

    const upstreamCall = mapValidatedUpload({ projectId: PROJECT_ID, filePath: prdFilePath, fileName: "billing.txt" });

    expect(upstreamCall.multipartFormData?.files[0].fileName).toBe("billing.txt");
    expect(upstreamCall.multipartFormData?.files[0].contentType).toBe("text/plain");
  });

  it.each(["spec.pdf", "spec.docx", "spec"])("refuses %s, which PRD processing cannot read as text", (fileName) => {
    const prdFilePath = writePrdFile(fileName, Buffer.from([0x25, 0x50, 0x44, 0x46]));

    expect(() => mapValidatedUpload({ projectId: PROJECT_ID, filePath: prdFilePath })).toThrow(
      /convert it to Markdown or plain text first/,
    );
  });

  it("refuses a missing file and an empty one", () => {
    const emptyPrdPath = writePrdFile("empty.md", "");

    expect(() => mapValidatedUpload({ projectId: PROJECT_ID, filePath: path.join(prdDir, "absent.md") })).toThrow(
      /was not found/,
    );
    expect(() => mapValidatedUpload({ projectId: PROJECT_ID, filePath: emptyPrdPath })).toThrow(/is empty/);
  });

  it("still sends base64 content passed in, under its fileName", () => {
    const contentBase64 = Buffer.from(PRD_MARKDOWN).toString("base64");

    const upstreamCall = mapValidatedUpload({ projectId: PROJECT_ID, fileName: "remote.md", contentBase64: contentBase64 });

    expect(upstreamCall.multipartFormData?.files).toEqual([
      { fieldName: "file", fileName: "remote.md", contentType: "application/octet-stream", fileBase64: contentBase64 },
    ]);
  });

  it("takes exactly one of filePath or contentBase64, and a fileName with contentBase64", () => {
    const uploadSchema = getQaToolByName("muggle-remote-prd-file-upload")!.inputSchema;
    const prdFilePath = writePrdFile("both.md", PRD_MARKDOWN);

    expect(uploadSchema.safeParse({ projectId: PROJECT_ID }).success).toBe(false);
    expect(
      uploadSchema.safeParse({ projectId: PROJECT_ID, filePath: prdFilePath, fileName: "x.md", contentBase64: "eA==" })
        .success,
    ).toBe(false);
    expect(uploadSchema.safeParse({ projectId: PROJECT_ID, contentBase64: "eA==" }).success).toBe(false);
  });
});
