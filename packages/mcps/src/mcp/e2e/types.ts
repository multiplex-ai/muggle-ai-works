/**
 * Type definitions for cloud E2E acceptance gateway tools.
 */

import type { ZodSchema } from "zod";

import type { IEntityReferenceField } from "../contracts/entity-reference-types.js";
import type { DashboardLinkTarget } from "../../shared/dashboard-link/index.js";

/**
 * MCP error codes.
 */
export enum McpErrorCode {
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  INVALID_ARGUMENT = "INVALID_ARGUMENT",
  INSUFFICIENT_BALANCE = "INSUFFICIENT_BALANCE",
  UPSTREAM_ERROR = "UPSTREAM_ERROR",
  INTERNAL_ERROR = "INTERNAL_ERROR",
}

/**
 * Gateway error with MCP error code.
 */
export class GatewayError extends Error {
  /** MCP error code. */
  public readonly code: McpErrorCode;

  /** HTTP status code (if applicable). */
  public readonly statusCode?: number;

  /** Additional error details. */
  public readonly details?: Record<string, unknown>;

  constructor(params: {
    code: McpErrorCode;
    message: string;
    statusCode?: number;
    details?: Record<string, unknown>;
  }) {
    super(params.message);
    this.name = "GatewayError";
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.details = params.details;
  }
}

/**
 * One file part of a multipart upload.
 */
export interface IUpstreamMultipartFile {
  /** Form field the file is sent under (e.g., "file"); repeat it to send several files under one field. */
  fieldName: string;
  /** File name to provide to upstream. */
  fileName: string;
  /** MIME type for the uploaded file. */
  contentType: string;
  /** Base64-encoded file bytes. */
  fileBase64: string;
}

/**
 * A file on this machine sent as the whole raw request body, streamed rather than buffered.
 */
export interface IUpstreamFileBody {
  /** Resolved path of the file to stream. */
  filePath: string;
  /** Content-Type header to send. */
  contentType: string;
  /** File size, sent as Content-Length. */
  sizeBytes: number;
}

/**
 * Multipart form-data body: plain text fields followed by file parts.
 */
export interface IUpstreamMultipartFormData {
  /** Text fields by form field name. */
  textFields?: Record<string, string>;
  /** File parts, sent in order. */
  files: IUpstreamMultipartFile[];
}

/**
 * Mapped upstream HTTP call specification.
 */
export interface IUpstreamCall {
  /** HTTP method. */
  method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";

  /** Path relative to prompt-service base URL. */
  path: string;

  /** Query parameters. */
  queryParams?: Record<string, string | number | boolean | undefined>;

  /** Request body (for POST/PUT/PATCH/DELETE). */
  body?: unknown;

  /** Optional multipart form-data upload. */
  multipartFormData?: IUpstreamMultipartFormData;

  /** Optional file streamed from disk as the raw body. */
  fileBody?: IUpstreamFileBody;

  /** Timeout in milliseconds (overrides default). */
  timeoutMs?: number;

  /** True when the route answers with file bytes rather than JSON; the response data is then a Buffer. */
  isBinaryResponse?: boolean;
}

/** A prompt-service route an agent may reach although no allowed prefix covers it. */
export interface IAllowedUpstreamRoute {
  /** Methods the route is open to. */
  methods: readonly IUpstreamCall["method"][];
  /** Whole path the route matches. */
  pathPattern: RegExp;
}

/**
 * Upstream response.
 */
export interface IUpstreamResponse<T = unknown> {
  /** HTTP status code. */
  statusCode: number;
  /** Response data. */
  data: T;
  /** Response headers. */
  headers: Record<string, string>;
}

/**
 * Caller credentials for API requests.
 */
export interface ICallerCredentials {
  /** Bearer token (from device code flow or config). */
  bearerToken?: string;
  /** API key (from device code flow or config). */
  apiKey?: string;
}

/**
 * Cloud E2E acceptance tool definition with schema, description, and implementation.
 */
export interface IQaToolDefinition {
  /** Tool name (used in MCP). */
  name: string;

  /** Tool description (shown to LLM). */
  description: string;

  /** Input schema (Zod). */
  inputSchema: ZodSchema;

  /** Whether this tool requires authentication (default: true). */
  requiresAuth?: boolean;

  /** Input fields that take a full ID or a project short ID; short IDs are resolved before `mapToUpstream`. */
  entityReferenceFields?: IEntityReferenceField[];

  /** Map validated input to upstream call. */
  mapToUpstream: (input: unknown) => IUpstreamCall;

  /**
   * Calls the input needs after the primary one, run in order once each call before it succeeded; the
   * tool answers with the last call's response. Absent or empty when the primary call is the whole write.
   */
  mapToFollowUpUpstream?: (input: unknown) => IUpstreamCall[];

  /** Map upstream response to tool output. */
  mapFromUpstream?: (response: IUpstreamResponse, input?: unknown) => unknown;

  /**
   * Tool output when the upstream answers NOT_FOUND because the entity has nothing saved, so the read
   * succeeds with that answer instead of failing. Absent when NOT_FOUND is an error for the tool.
   */
  mapNotFound?: (input: unknown) => unknown;

  /**
   * Dashboard page the response is viewable on, or null when the ids it needs are missing. The
   * executor resolves it against the MCP's own lane and attaches it as `dashboardUrl`.
   */
  dashboardLink?: (input: unknown, response: IUpstreamResponse) => DashboardLinkTarget | null;

  /**
   * Local handler for tools that don't make upstream calls.
   * Used for auth tools and recommendation tools.
   */
  localHandler?: (input: unknown, correlationId: string) => Promise<unknown>;
}
