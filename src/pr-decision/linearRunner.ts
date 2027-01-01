import { spawnSync } from "child_process";
import { LINEAR_API_KEY_ENV, LINEAR_CHILD_TIMEOUT_MS, LINEAR_REQUEST_SCRIPT } from "./constants.js";
import type { LinearResponse, LinearRunner } from "./types.js";

function failureResponse(reason: string, apiKey: string): LinearResponse {
  return { data: null, errorMessage: reason.split(apiKey).join("[redacted]").split(/\r?\n/)[0] };
}

/**
 * A runner sending each request to Linear from a child `node` process, the key reaching the child only through its
 * environment; null when `LINEAR_API_KEY` is not set.
 */
export function createLinearRunner(environment: Record<string, string | undefined>): LinearRunner | null {
  const apiKey = environment[LINEAR_API_KEY_ENV];
  if (apiKey === undefined || apiKey === "") return null;
  return (query, variables) => {
    const child = spawnSync(process.execPath, ["-e", LINEAR_REQUEST_SCRIPT], {
      input: JSON.stringify({ query: query, variables: variables }),
      env: { ...environment, [LINEAR_API_KEY_ENV]: apiKey },
      encoding: "utf8",
      timeout: LINEAR_CHILD_TIMEOUT_MS,
      windowsHide: true,
    });
    if (child.error !== undefined) return failureResponse(`Linear request did not run: ${child.error.message}`, apiKey);
    if (child.status !== 0) return failureResponse(`Linear request exited with status ${child.status}`, apiKey);
    try {
      const parsed = JSON.parse(child.stdout) as { data?: unknown; errorMessage?: unknown };
      const errorMessage = typeof parsed.errorMessage === "string" ? parsed.errorMessage : null;
      if (errorMessage !== null) return failureResponse(errorMessage, apiKey);
      return { data: parsed.data ?? null, errorMessage: null };
    } catch {
      return failureResponse("Linear request printed an unreadable answer", apiKey);
    }
  };
}
