/**
 * Tests for the final report and report export tools on the cloud E2E registry: each maps to its
 * route, sends language only when set, and rejects formats and languages the backend does not accept.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("../shared/config.js", () => ({
  getConfig: () => ({
    logLevel: "silent",
    serverName: "test",
    serverVersion: "0.0.0",
    e2e: { promptServiceBaseUrl: "http://test.invalid", requestTimeoutMs: 1000, workflowTimeoutMs: 1000 },
  }),
}));

vi.mock("../shared/logger.js", () => {
  const noop = () => undefined;
  const fakeLogger = { info: noop, warn: noop, error: noop, debug: noop, verbose: noop, silly: noop, child: () => fakeLogger };
  return { getLogger: () => fakeLogger, createChildLogger: () => fakeLogger, resetLogger: noop };
});

vi.mock("../shared/auth.js", () => ({
  getCallerCredentialsAsync: vi.fn(async () => ({ bearerToken: "test-token" })),
}));

import {
  ReportExportCreateInputSchema,
  ReportExportFormatEnum,
  ReportExportGetInputSchema,
  ReportExportLanguageEnum,
  ReportFinalGenerateInputSchema,
} from "../mcp/e2e/contracts/index.js";
import { getQaToolByName } from "../mcp/tools/e2e/tool-registry.js";

const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const REPORT_ID = "33333333-3333-4333-8333-333333333333";
const EXPORT_ID = "44444444-4444-4444-8444-444444444444";
const REPORT_EXPORTS_ROUTE = "/v1/protected/muggle-test/report/exports";

function mapToolInput(toolName: string, toolInput: Record<string, unknown>) {
  const tool = getQaToolByName(toolName)!;
  return tool.mapToUpstream(tool.inputSchema.parse(toolInput));
}

describe("muggle-remote-report-final-generate", () => {
  it("posts the project and format without a language when none is set", () => {
    const upstreamCall = mapToolInput("muggle-remote-report-final-generate", {
      projectId: PROJECT_ID,
      exportFormat: ReportExportFormatEnum.Pdf,
    });

    expect(upstreamCall.method).toBe("POST");
    expect(upstreamCall.path).toBe("/v1/protected/muggle-test/report/final/generate");
    expect(upstreamCall.body).toEqual({ projectId: PROJECT_ID, exportFormat: "pdf" });
  });

  it("forwards the language when set", () => {
    const upstreamCall = mapToolInput("muggle-remote-report-final-generate", {
      projectId: PROJECT_ID,
      exportFormat: ReportExportFormatEnum.Markdown,
      language: ReportExportLanguageEnum.TraditionalChinese,
    });

    expect(upstreamCall.body).toEqual({ projectId: PROJECT_ID, exportFormat: "markdown", language: "zh-TW" });
  });

  it.each([
    ["an unknown format", { projectId: PROJECT_ID, exportFormat: "docx" }],
    ["an unknown language", { projectId: PROJECT_ID, exportFormat: "pdf", language: "fr" }],
  ])("rejects %s", (_caseName, toolInput) => {
    expect(ReportFinalGenerateInputSchema.safeParse(toolInput).success).toBe(false);
  });
});

describe("muggle-remote-report-export-create", () => {
  it("posts the report and format without a language when none is set", () => {
    const upstreamCall = mapToolInput("muggle-remote-report-export-create", {
      reportId: REPORT_ID,
      exportFormat: ReportExportFormatEnum.Html,
    });

    expect(upstreamCall.method).toBe("POST");
    expect(upstreamCall.path).toBe(REPORT_EXPORTS_ROUTE);
    expect(upstreamCall.body).toEqual({ reportId: REPORT_ID, exportFormat: "html" });
    expect(upstreamCall.queryParams).toBeUndefined();
  });

  it("forwards the language when set", () => {
    const upstreamCall = mapToolInput("muggle-remote-report-export-create", {
      reportId: REPORT_ID,
      exportFormat: ReportExportFormatEnum.Pdf,
      language: ReportExportLanguageEnum.SimplifiedChinese,
    });

    expect(upstreamCall.body).toEqual({ reportId: REPORT_ID, exportFormat: "pdf", language: "zh-CN" });
  });

  it.each([
    ["no reportId", { exportFormat: "pdf" }],
    ["a reportId that is not a UUID", { reportId: "RPT-1", exportFormat: "pdf" }],
    ["no format", { reportId: REPORT_ID }],
    ["an unknown language", { reportId: REPORT_ID, exportFormat: "pdf", language: "en-US" }],
  ])("rejects %s", (_caseName, toolInput) => {
    expect(ReportExportCreateInputSchema.safeParse(toolInput).success).toBe(false);
  });
});

describe("muggle-remote-report-export-get", () => {
  it("reads the export by id", () => {
    const upstreamCall = mapToolInput("muggle-remote-report-export-get", { exportId: EXPORT_ID });

    expect(upstreamCall.method).toBe("GET");
    expect(upstreamCall.path).toBe(`${REPORT_EXPORTS_ROUTE}/${EXPORT_ID}`);
    expect(upstreamCall.body).toBeUndefined();
    expect(upstreamCall.queryParams).toBeUndefined();
  });

  it("encodes the export id in the path", () => {
    const upstreamCall = mapToolInput("muggle-remote-report-export-get", { exportId: "a/b c" });

    expect(upstreamCall.path).toBe(`${REPORT_EXPORTS_ROUTE}/a%2Fb%20c`);
  });

  it("rejects an empty export id", () => {
    expect(ReportExportGetInputSchema.safeParse({ exportId: "" }).success).toBe(false);
  });
});
