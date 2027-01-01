import { PathOutsideRootsError } from "../../service-isolation/path-outside-roots-error.js";
import { WatchCapability } from "../capabilities/types.js";
import { runWithServiceGuard } from "../isolation/isolation-runtime.js";
import { readWatchSnapshot } from "../ledger.js";
import { WatchEventKind, WatchEventSource } from "../types.js";
import { API_PREFIX } from "./constants.js";
import {
  armPullRequestAction,
  installServiceAction,
  isSwitchValue,
  readControlPlaneOverview,
  readLocalE2eView,
  restartSessionAction,
  runTickAction,
  setKeptDownAction,
  switchCapabilityAction,
  uninstallServiceAction,
} from "./control-plane-service.js";
import type { ApiRequest, ApiResponse, ControlPlaneDeps } from "./types.js";

function jsonResponse(status: number, body: unknown): ApiResponse {
  return { status: status, body: body };
}

function badRequest(message: string): ApiResponse {
  return jsonResponse(400, { error: message });
}

function fieldsOf(body: unknown): Record<string, unknown> | undefined {
  return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
}

function stringField(body: unknown, name: string): string | undefined {
  const value = fieldsOf(body)?.[name];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function booleanField(body: unknown, name: string): boolean | undefined {
  const value = fieldsOf(body)?.[name];
  return typeof value === "boolean" ? value : undefined;
}

function enumField<T extends string>(values: Record<string, T>, body: unknown, name: string): T | undefined {
  const value = fieldsOf(body)?.[name];
  return Object.values(values).find((candidate) => candidate === value);
}

// Install and uninstall write the OS scheduler's own entry, which lies outside the roots by design.
function routeUnguarded(request: ApiRequest, deps: ControlPlaneDeps): ApiResponse | undefined {
  if (request.method !== "POST") return undefined;
  if (request.path === `${API_PREFIX}/service/install`) return jsonResponse(200, installServiceAction(deps));
  if (request.path === `${API_PREFIX}/service/uninstall`) {
    const isConfirmed = booleanField(request.body, "confirm");
    if (isConfirmed !== true) return badRequest("uninstall needs { \"confirm\": true }");
    return jsonResponse(200, uninstallServiceAction(deps, isConfirmed));
  }
  return undefined;
}

function routeGuarded(request: ApiRequest, deps: ControlPlaneDeps): ApiResponse {
  const { method, path, body } = request;
  if (method === "GET" && path === `${API_PREFIX}/overview`) {
    const kindParam = request.query.get("kind");
    const eventKind = Object.values(WatchEventKind).find((kind) => kind === kindParam);
    if (kindParam !== null && kindParam !== "" && eventKind === undefined) return badRequest(`unknown event kind ${kindParam}`);
    return jsonResponse(200, readControlPlaneOverview(deps, eventKind));
  }
  if (method === "GET" && path === `${API_PREFIX}/local-e2e`) return jsonResponse(200, readLocalE2eView(deps, readWatchSnapshot(deps.paths.watchDir)));
  if (method !== "POST") return jsonResponse(404, { error: `no route ${method} ${path}` });
  if (path === `${API_PREFIX}/capabilities`) {
    const capability = enumField(WatchCapability, body, "capability");
    const value = fieldsOf(body)?.value;
    if (capability === undefined) return badRequest("capability must name a watch capability");
    if (!isSwitchValue(value)) return badRequest("value must be always, ask or never");
    return jsonResponse(200, switchCapabilityAction(deps, capability, value));
  }
  if (path === `${API_PREFIX}/sessions/restart`) {
    const sessionId = stringField(body, "sessionId");
    if (sessionId === undefined) return badRequest("sessionId is required");
    return jsonResponse(200, restartSessionAction(deps, sessionId));
  }
  if (path === `${API_PREFIX}/sessions/keep-down`) {
    const sessionId = stringField(body, "sessionId");
    const isKeptDown = booleanField(body, "isKeptDown");
    if (sessionId === undefined || isKeptDown === undefined) return badRequest("sessionId and isKeptDown are required");
    return jsonResponse(200, setKeptDownAction(deps, sessionId, isKeptDown));
  }
  if (path === `${API_PREFIX}/pull-requests/arm`) {
    const url = stringField(body, "url");
    if (url === undefined) return badRequest("url is required");
    return jsonResponse(200, armPullRequestAction(deps, url));
  }
  if (path === `${API_PREFIX}/tick`) return jsonResponse(200, runTickAction(deps));
  return jsonResponse(404, { error: `no route ${method} ${path}` });
}

/**
 * Answer one authorized API request. Every route but install and uninstall
 * runs under the service's path guard, so the control plane reaches no file
 * the scheduled pass could not. A refused path answers 403.
 */
export function handleApiRequest(request: ApiRequest, deps: ControlPlaneDeps): ApiResponse {
  const unguarded = routeUnguarded(request, deps);
  if (unguarded !== undefined) return unguarded;
  try {
    return runWithServiceGuard(deps.paths, deps.platform, () => routeGuarded(request, deps), WatchEventSource.Gui, deps.roots);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonResponse(error instanceof PathOutsideRootsError ? 403 : 500, { error: message });
  }
}
