/**
 * HTTP client for forwarding requests to prompt-service.
 */

import * as fs from "node:fs";

import axios, { AxiosError, AxiosInstance, AxiosRequestConfig } from "axios";

import { getConfig } from "../../shared/config.js";
import { detectMcpHost } from "../../shared/host_detection.js";
import { getInstallId } from "../../shared/install_id.js";
import { getLogger } from "../../shared/logger.js";
import { readReleaseManifest } from "../../shared/release_manifest.js";

import { BUG_REPORTS_PATH } from "../../shared/bug-report/index.js";
import {
  ALLOWED_UPSTREAM_ROUTE_PATTERNS,
  INSUFFICIENT_BALANCE_STATUS,
  PUBLIC_UPSTREAM_PATHS,
  SESSION_EXPIRED_BODY_CODE,
  SESSION_EXPIRED_MESSAGE,
  WORKFLOW_RUN_PREFIX,
} from "./upstream-client-constants.js";
import { readUpstreamErrorBodyCode, readUpstreamErrorBodyMessage, readUpstreamErrorFacts } from "./upstream-error-body.js";
import {
  GatewayError,
  ICallerCredentials,
  IUpstreamCall,
  IUpstreamMultipartFormData,
  IUpstreamResponse,
  McpErrorCode,
} from "./types.js";

/** Methods that change state upstream: they may carry a JSON body, and a timeout may still have applied them. */
const MUTATING_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

/** Allowed upstream path prefixes. */
const ALLOWED_UPSTREAM_PREFIXES = [
  "/v1/protected/muggle-test/",
  "/v1/protected/wallet/",
  "/v1/protected/api-keys",
  "/v1/protected/actionScript/",
  "/v1/protected/ios-pool/",
  `${WORKFLOW_RUN_PREFIX}/`,
  BUG_REPORTS_PATH,
  // Only the caller's own membership read: the other organization admin routes stay out of an agent's reach.
  "/v1/protected/organizations/my-organizations",
];

/**
 * Client for forwarding requests to prompt-service with auth passthrough.
 */
export class PromptServiceClient {
  private readonly httpClient: AxiosInstance;
  private readonly baseUrl: string;
  private readonly requestTimeoutMs: number;

  constructor() {
    const config = getConfig();
    this.baseUrl = config.e2e.promptServiceBaseUrl;
    this.requestTimeoutMs = config.e2e.requestTimeoutMs;

    this.httpClient = axios.create({
      baseURL: this.baseUrl,
      timeout: this.requestTimeoutMs,
      validateStatus: () => true,
    });
  }

  /**
   * Validate that the upstream path is within an allowed prefix, or is an allowed route for this method.
   * @param method - HTTP method of the call.
   * @param path - Path to validate.
   * @throws GatewayError if path is not allowed.
   */
  private validatePath(method: IUpstreamCall["method"], path: string): void {
    const isAllowed =
      PUBLIC_UPSTREAM_PATHS.includes(path) ||
      ALLOWED_UPSTREAM_PREFIXES.some((prefix) => path.startsWith(prefix)) ||
      ALLOWED_UPSTREAM_ROUTE_PATTERNS.some(
        (allowedRoute) => allowedRoute.methods.includes(method) && allowedRoute.pathPattern.test(path),
      );

    if (!isAllowed) {
      const logger = getLogger();
      logger.error("Path not in allowlist", {
        path: path,
        allowedPrefixes: ALLOWED_UPSTREAM_PREFIXES,
      });
      throw new GatewayError({
        code: McpErrorCode.FORBIDDEN,
        message: `Path '${path}' is not allowed`,
      });
    }
  }

  /**
   * Build headers for upstream request with credential forwarding.
   * @param credentials - Caller credentials to forward.
   * @param correlationId - Request correlation ID.
   * @returns Headers object.
   */
  private buildHeaders(
    credentials: ICallerCredentials,
    correlationId: string,
  ): Record<string, string> {
    // Release identity + per-install identity + host detection, sent on every
    // backend call. The backend's clientIdentityMiddleware (see
    // muggle-ai-prompt-service/src/middleware/clientIdentity.ts) reads these
    // and decorates its own telemetry so fleet visibility and incident
    // attribution can slice by client release, install, and host. See
    // muggle-ai-brain/execution/2026-04-07-release-telemetry-rollout/design.md
    // §5 Category B and §9 canonical schema.
    const manifest = readReleaseManifest();
    const installId = getInstallId();
    const host = detectMcpHost();

    const headers: Record<string, string> = {
      "X-Correlation-Id": correlationId,
      "X-Client-Service-Name": manifest.serviceName,
      "X-Client-Release": manifest.release,
      "X-Client-Build-Id": manifest.buildId,
      "X-Client-Commit-Sha": manifest.commitSha,
      "X-Client-Install-Id": installId,
      "X-Client-Host": host,
    };

    if (credentials.bearerToken) {
      headers["Authorization"] = credentials.bearerToken.startsWith("Bearer ")
        ? credentials.bearerToken
        : `Bearer ${credentials.bearerToken}`;
    }

    if (credentials.apiKey) {
      headers["x-api-key"] = credentials.apiKey;
    }

    return headers;
  }

  /**
   * Build query string from parameters.
   * @param params - Query parameters.
   * @returns Query string (without leading '?').
   */
  private buildQueryString(
    params?: Record<string, string | number | boolean | undefined>,
  ): string {
    if (!params) {
      return "";
    }

    const entries = Object.entries(params)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);

    return entries.length > 0 ? `?${entries.join("&")}` : "";
  }

  /**
   * Build the multipart body for an upload.
   * @param multipartFormData - Text fields and file parts to send, file bytes base64-encoded.
   * @returns Form data holding each text field, then each decoded file under its field name.
   */
  private buildMultipartBody(multipartFormData: IUpstreamMultipartFormData): FormData {
    const uploadForm = new FormData();
    for (const [fieldName, fieldValue] of Object.entries(multipartFormData.textFields ?? {})) {
      uploadForm.append(fieldName, fieldValue);
    }
    for (const multipartFile of multipartFormData.files) {
      uploadForm.append(
        multipartFile.fieldName,
        new Blob([Buffer.from(multipartFile.fileBase64, "base64")], { type: multipartFile.contentType }),
        multipartFile.fileName,
      );
    }
    return uploadForm;
  }

  /**
   * Map HTTP status code to MCP error code.
   * @param statusCode - HTTP status code.
   * @returns MCP error code.
   */
  private mapStatusToErrorCode(statusCode: number): McpErrorCode {
    if (statusCode === 401) {
      return McpErrorCode.UNAUTHORIZED;
    }
    if (statusCode === 403) {
      return McpErrorCode.FORBIDDEN;
    }
    if (statusCode === 404) {
      return McpErrorCode.NOT_FOUND;
    }
    if (statusCode === INSUFFICIENT_BALANCE_STATUS) {
      return McpErrorCode.INSUFFICIENT_BALANCE;
    }
    if (statusCode >= 400 && statusCode < 500) {
      return McpErrorCode.INVALID_ARGUMENT;
    }
    return McpErrorCode.UPSTREAM_ERROR;
  }

  /**
   * Format upstream error response into a user-friendly message.
   * @param statusCode - HTTP status code.
   * @param data - Response data from upstream.
   * @returns User-friendly error message.
   */
  private formatUpstreamErrorMessage(statusCode: number, data: unknown): string {
    // A 401's `error` field is a bare status word ("Unauthorized"), so only a real message or a named reason replaces the expiry text.
    if (statusCode === 401) {
      const bodyMessage = readUpstreamErrorBodyMessage(data);
      const isSessionExpired = readUpstreamErrorBodyCode(data) === SESSION_EXPIRED_BODY_CODE;
      return isSessionExpired || bodyMessage === undefined ? SESSION_EXPIRED_MESSAGE : bodyMessage;
    }

    const responseData = data as {
      error?: string;
      message?: string;
      detail?: string;
      details?: string;
    } | null;

    const rawMessage =
      responseData?.message ||
      responseData?.error ||
      responseData?.detail ||
      responseData?.details;

    if (rawMessage && typeof rawMessage === "string") {
      let cleaned = rawMessage
        .replace(/^Error:\s*/i, "")
        .replace(/^INVALID_ARGUMENT:\s*/i, "")
        .replace(/^NOT_FOUND:\s*/i, "")
        .replace(/^FORBIDDEN:\s*/i, "");

      cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      return cleaned;
    }

    switch (statusCode) {
      case 400:
        return "Invalid request. Please check your input parameters.";
      case 403:
        return "You don't have permission to perform this action.";
      case 404:
        return "The requested resource was not found.";
      case 409:
        return "A conflict occurred. The resource may already exist.";
      case 429:
        return "Too many requests. Please wait and try again.";
      case 500:
        return "The service encountered an error. Please try again later.";
      case 502:
      case 503:
      case 504:
        return "The service is temporarily unavailable. Please try again later.";
      default:
        return `Request failed with status ${statusCode}.`;
    }
  }

  /**
   * Execute an upstream call to prompt-service.
   * @param call - Upstream call specification.
   * @param credentials - Caller credentials to forward.
   * @param correlationId - Request correlation ID.
   * @returns Upstream response.
   * @throws GatewayError on validation or upstream errors.
   */
  async execute<T = unknown>(
    call: IUpstreamCall,
    credentials: ICallerCredentials,
    correlationId: string,
  ): Promise<IUpstreamResponse<T>> {
    const logger = getLogger();

    const isPublicPath = PUBLIC_UPSTREAM_PATHS.includes(call.path);
    if (!isPublicPath && !credentials.bearerToken && !credentials.apiKey) {
      throw new GatewayError({
        code: McpErrorCode.UNAUTHORIZED,
        message: "Missing authentication. Please run 'muggle login' to authenticate.",
      });
    }

    // Validate path
    this.validatePath(call.method, call.path);

    const url = call.path + this.buildQueryString(call.queryParams);
    const headers = this.buildHeaders(credentials, correlationId);
    const timeout = call.timeoutMs || this.requestTimeoutMs;

    const startTime = Date.now();

    logger.info("Upstream request", {
      correlationId: correlationId,
      method: call.method,
      path: call.path,
      hasBody: !!call.body,
    });

    try {
      const requestConfig: AxiosRequestConfig = {
        method: call.method,
        url: url,
        headers: headers,
        timeout: timeout,
        ...(call.isBinaryResponse && { responseType: "arraybuffer" as const }),
      };

      if (call.fileBody) {
        requestConfig.data = fs.createReadStream(call.fileBody.filePath);
        requestConfig.headers = {
          ...headers,
          "Content-Type": call.fileBody.contentType,
          "Content-Length": String(call.fileBody.sizeBytes),
        };
        // axios caps bodies at 10 MB by default; a build archive is far larger.
        requestConfig.maxBodyLength = Infinity;
      } else if (call.multipartFormData) {
        // No Content-Type here: axios writes multipart/form-data with the part boundary, and a
        // JSON Content-Type would make it serialize the form as JSON instead.
        requestConfig.data = this.buildMultipartBody(call.multipartFormData);
      } else if (call.body && MUTATING_METHODS.includes(call.method)) {
        requestConfig.data = call.body;
        requestConfig.headers = {
          ...headers,
          "Content-Type": "application/json",
        };
      } else {
        requestConfig.headers = {
          ...headers,
          "Content-Type": "application/json",
        };
      }

      const response = await this.httpClient.request(requestConfig);
      const latency = Date.now() - startTime;

      logger.info("Upstream response", {
        correlationId: correlationId,
        statusCode: response.status,
        latencyMs: latency,
      });

      // Handle error responses
      if (response.status >= 400) {
        const errorCode = this.mapStatusToErrorCode(response.status);
        const errorMessage = this.formatUpstreamErrorMessage(response.status, response.data);
        // A refusal's body names its reason and facts (balance, cap, organization); a 5xx body is raw exception text.
        const refusalFacts = response.status < 500 ? readUpstreamErrorFacts(response.data) : undefined;

        throw new GatewayError({
          code: errorCode,
          message: errorMessage,
          statusCode: response.status,
          ...(refusalFacts && { details: refusalFacts }),
        });
      }

      // Extract response headers
      const responseHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(response.headers)) {
        if (typeof value === "string") {
          responseHeaders[key.toLowerCase()] = value;
        }
      }

      return {
        statusCode: response.status,
        data: response.data as T,
        headers: responseHeaders,
      };
    } catch (error) {
      const latency = Date.now() - startTime;

      if (error instanceof GatewayError) {
        throw error;
      }

      if (error instanceof AxiosError) {
        logger.error("Upstream request failed", {
          correlationId: correlationId,
          error: error.message,
          code: error.code,
          latencyMs: latency,
        });

        if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
          // A timeout says the answer never arrived, never that the work did not happen: the
          // request reached the backend and may have been applied. Reported as a bare failure,
          // the caller retries — and a retried write is applied twice, or is read back later as
          // a change nobody believes they made. Seen live: a test-case update timed out three
          // times, each attempt landing upstream, while every reply said the edit had failed.
          throw new GatewayError({
            code: McpErrorCode.UPSTREAM_ERROR,
            message: MUTATING_METHODS.includes(call.method)
              ? `Request timeout after ${timeout}ms. This ${call.method} may still have been applied upstream — re-read the resource before retrying, since a retry can apply it a second time.`
              : `Request timeout after ${timeout}ms`,
            details: { upstreamPath: call.path },
          });
        }

        throw new GatewayError({
          code: McpErrorCode.UPSTREAM_ERROR,
          message: `Upstream connection error: ${error.message}`,
          details: { upstreamPath: call.path },
        });
      }

      logger.error("Unknown upstream error", {
        correlationId: correlationId,
        error: String(error),
        latencyMs: latency,
      });

      throw new GatewayError({
        code: McpErrorCode.INTERNAL_ERROR,
        message: "Internal gateway error",
      });
    }
  }
}

/** Singleton client instance. */
let clientInstance: PromptServiceClient | null = null;

/**
 * Get the PromptServiceClient instance (singleton).
 * @returns PromptServiceClient instance.
 */
export function getPromptServiceClient(): PromptServiceClient {
  if (!clientInstance) {
    clientInstance = new PromptServiceClient();
  }
  return clientInstance;
}
