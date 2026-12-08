/**
 * Reads the backend runs a leased local service is executing.
 *
 * A prompt-service running on the local stack dispatches its workflows to the
 * local Studio execution node, which runs them without any local run touching
 * the lease. The node's own count of in-flight executions is what proves the
 * stack is in use, so the lease reads it rather than trusting anyone to say so.
 */

import * as http from "node:http";

import {
  BACKEND_EXECUTIONS_HOST,
  BACKEND_EXECUTIONS_PATH,
  BACKEND_EXECUTIONS_PROBE_ENV,
  BACKEND_EXECUTIONS_TIMEOUT_MS,
  BACKEND_HEALTH_PATH,
} from "./service-stack-constants.js";
import type { BackendExecutionReader, IStackRecord, StackPortBusy } from "./service-stack-types.js";

/**
 * How many executions the service on a loopback port has in flight.
 *
 * @param port - A leased port.
 * @returns `totalActive` from its execution listing, else `activeExecutions.localActiveExecutions` from its health
 *   check when the listing is refused (a node enforcing JWT auth); 0 when neither answers with a count in time.
 */
export async function readBackendExecutionCount(port: number): Promise<number> {
  const listing = await readLoopbackJson(port, BACKEND_EXECUTIONS_PATH);
  if (listing !== null) return positiveCount((listing as { totalActive?: unknown }).totalActive);
  const health = await readLoopbackJson(port, BACKEND_HEALTH_PATH);
  if (health === null) return 0;
  return positiveCount((health as { activeExecutions?: { localActiveExecutions?: unknown } }).activeExecutions?.localActiveExecutions);
}

/** The JSON object a loopback GET answers with 200, or null on any other status, a non-object body, or a failure. */
async function readLoopbackJson(port: number, requestPath: string): Promise<object | null> {
  return await new Promise<object | null>((resolve) => {
    const request = http.get(
      { host: BACKEND_EXECUTIONS_HOST, port: port, path: requestPath, timeout: BACKEND_EXECUTIONS_TIMEOUT_MS },
      (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          resolve(null);
          return;
        }
        let body = "";
        response.setEncoding("utf-8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () => resolve(parseJsonObject(body)));
        response.on("error", () => resolve(null));
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(null));
  });
}

function parseJsonObject(body: string): object | null {
  try {
    const parsed: unknown = JSON.parse(body);
    return typeof parsed === "object" && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

function positiveCount(reported: unknown): number {
  return typeof reported === "number" && reported > 0 ? reported : 0;
}

/**
 * Which of the ports any lease claims are executing backend runs now, read once for a ledger decision.
 *
 * @param params.record - The ledger as read; its leases name the ports to read.
 * @param params.readExecutionCount - Reader for one port; the HTTP one unless a test injects its own.
 * @returns A lookup of the busy ports; nothing is busy when the probe is switched off.
 */
export async function readBusyStackPorts(params: {
  record: IStackRecord;
  readExecutionCount?: BackendExecutionReader;
}): Promise<StackPortBusy> {
  if (process.env[BACKEND_EXECUTIONS_PROBE_ENV] === "off" && params.readExecutionCount === undefined) return () => false;
  const readExecutionCount = params.readExecutionCount ?? readBackendExecutionCount;
  const ports = [...new Set(params.record.leases.flatMap((lease) => lease.needs.map((need) => need.port)))];
  const counts = await Promise.all(ports.map(async (port) => ({ port: port, count: await readExecutionCount(port) })));
  const busyPorts = new Set(counts.filter((reading) => reading.count > 0).map((reading) => reading.port));
  return (port) => busyPorts.has(port);
}
