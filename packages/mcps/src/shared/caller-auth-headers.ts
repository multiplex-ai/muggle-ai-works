import type { ICallerCredentials } from "./types.js";

/** The prompt service's auth headers for a caller: `Authorization: Bearer …` for an access token, `x-api-key` for a key. */
export function buildCallerAuthHeaders(credentials: ICallerCredentials): Record<string, string> {
  const headers: Record<string, string> = {};
  if (credentials.bearerToken) {
    headers["Authorization"] = credentials.bearerToken.startsWith("Bearer ") ? credentials.bearerToken : `Bearer ${credentials.bearerToken}`;
  }
  if (credentials.apiKey) {
    headers["x-api-key"] = credentials.apiKey;
  }
  return headers;
}
