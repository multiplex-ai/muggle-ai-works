import { createServer, type IncomingMessage, type ServerResponse } from "http";
import { readFileSync } from "fs";
import { extname, join } from "path";
import {
  API_PREFIX,
  FIXTURE_PAGE_BANNER,
  JSON_CONTENT_TYPE,
  LOOPBACK_ADDRESS,
  MAX_REQUEST_BODY_BYTES,
  MODE_HEADER_NAME,
  PAGE_CONTENT_TYPES,
  PAGE_FILES,
  PAGE_MODE_BANNER_PLACEHOLDER,
  PAGE_TITLE_PLACEHOLDER,
  PAGE_TITLES,
  PAGE_TOKEN_PLACEHOLDER,
  SECURITY_HEADERS,
  TOKEN_QUERY_NAME,
} from "./constants.js";
import { handleApiRequest } from "./control-plane-api.js";
import {
  createControlPlaneToken,
  isAllowedOrigin,
  isApiRequestAuthorized,
  isLoopbackHost,
  isTokenMatch,
  tokenCookieHeader,
  tokenCookieOf,
} from "./control-plane-security.js";
import { ControlPlaneMode, type ControlPlaneDeps, type RunningControlPlane } from "./types.js";

/** The page's files read once at start, so serving them touches no disk. */
export function loadPageFiles(pageDir: string): Map<string, string> {
  return new Map(Object.entries(PAGE_FILES).map(([route, fileName]) => [route, readFileSync(join(pageDir, fileName), "utf-8")]));
}

/** A request's body as text, refused past `MAX_REQUEST_BODY_BYTES`. */
export function readRequestBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let byteCount = 0;
    request.on("data", (chunk: Buffer) => {
      byteCount += chunk.length;
      if (byteCount > MAX_REQUEST_BODY_BYTES) {
        rejectBody(new Error("request body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf-8")));
    request.on("error", rejectBody);
  });
}

/**
 * Start the control plane on a loopback port, a free one unless `port` names one. Every request must name
 * this server on loopback and, when the browser says, come from its own page.
 * The printed URL's token is traded once for a cookie; every API call then
 * repeats it in a header, which no other site can set. The server stops after
 * `idleTimeoutMs` with no request, on `stop()`, or on the page's shutdown call.
 */
export function startControlPlane(options: {
  deps: ControlPlaneDeps;
  pageFiles: Map<string, string>;
  idleTimeoutMs: number;
  token?: string;
  /** A fixed port; unset binds a free one. */
  port?: number;
}): Promise<RunningControlPlane> {
  const token = options.token ?? createControlPlaneToken();
  const mode = options.deps.mode;
  const pageHtmlOf = (page: string): string =>
    page
      .replace(PAGE_TOKEN_PLACEHOLDER, token)
      .replace(PAGE_TITLE_PLACEHOLDER, PAGE_TITLES[mode])
      .replace(PAGE_MODE_BANNER_PLACEHOLDER, mode === ControlPlaneMode.Fixture ? FIXTURE_PAGE_BANNER : "");
  const send = (response: ServerResponse, status: number, contentType: string, body: string, extraHeaders: Record<string, string> = {}): void => {
    response.writeHead(status, { ...SECURITY_HEADERS, [MODE_HEADER_NAME]: mode, "Content-Type": contentType, ...extraHeaders });
    response.end(body);
  };
  const sendJson = (response: ServerResponse, status: number, body: unknown): void => send(response, status, JSON_CONTENT_TYPE, JSON.stringify(body));
  let port = 0;
  let idleTimer: NodeJS.Timeout | undefined;
  let resolveClosed: () => void = () => undefined;
  const closed = new Promise<void>((resolveClose) => {
    resolveClosed = resolveClose;
  });

  const server = createServer((request, response) => {
    void serve(request, response);
  });
  const stop = (): Promise<void> =>
    new Promise((resolveStop) => {
      if (idleTimer !== undefined) clearTimeout(idleTimer);
      server.close(() => resolveStop());
      server.closeAllConnections();
    });
  const armIdleTimer = (): void => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => void stop(), options.idleTimeoutMs);
  };
  server.on("close", () => resolveClosed());

  async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    armIdleTimer();
    if (!isLoopbackHost(request.headers.host, port)) return send(response, 421, "text/plain", "wrong host");
    const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
    if (!isAllowedOrigin(origin, port)) return send(response, 403, "text/plain", "wrong origin");
    const url = new URL(request.url ?? "/", `http://${LOOPBACK_ADDRESS}:${port}`);
    const isCookieValid = isTokenMatch(tokenCookieOf(request.headers.cookie), token);

    if (url.pathname.startsWith(`${API_PREFIX}/`)) {
      if (!isApiRequestAuthorized(request.headers, token)) return sendJson(response, 401, { error: "token required" });
      let body: unknown;
      if (request.method === "POST") {
        if (!(request.headers["content-type"] ?? "").startsWith("application/json")) return sendJson(response, 415, { error: "send JSON" });
        try {
          const text = await readRequestBody(request);
          body = text === "" ? {} : JSON.parse(text);
        } catch (error) {
          return sendJson(response, 400, { error: error instanceof Error ? error.message : "unreadable body" });
        }
      }
      if (request.method === "POST" && url.pathname === `${API_PREFIX}/shutdown`) {
        sendJson(response, 200, { isDone: true, message: "stopping" });
        void stop();
        return;
      }
      const answer = handleApiRequest({ method: request.method ?? "GET", path: url.pathname, query: url.searchParams, body: body }, options.deps);
      return sendJson(response, answer.status, answer.body);
    }

    if (request.method !== "GET") return send(response, 405, "text/plain", "method not allowed");
    const page = options.pageFiles.get(url.pathname);
    if (page === undefined) return send(response, 404, "text/plain", "not found");
    if (url.pathname === "/" && isTokenMatch(url.searchParams.get(TOKEN_QUERY_NAME) ?? undefined, token)) {
      // The token leaves the address bar at once; from here on it rides only in the cookie.
      return send(response, 303, "text/plain", "", { Location: "/", "Set-Cookie": tokenCookieHeader(token) });
    }
    if (!isCookieValid) return send(response, 401, "text/plain", "open the address muggle watch ui printed");
    const fileName = PAGE_FILES[url.pathname];
    const contentType = PAGE_CONTENT_TYPES[extname(fileName)] ?? "text/plain";
    send(response, 200, contentType, url.pathname === "/" ? pageHtmlOf(page) : page);
  }

  return new Promise((resolveStart, rejectStart) => {
    server.once("error", rejectStart);
    server.listen({ port: options.port ?? 0, host: LOOPBACK_ADDRESS }, () => {
      const address = server.address();
      port = typeof address === "object" && address !== null ? address.port : 0;
      armIdleTimer();
      resolveStart({
        url: `http://${LOOPBACK_ADDRESS}:${port}/?${TOKEN_QUERY_NAME}=${token}`,
        port: port,
        token: token,
        stop: stop,
        closed: closed,
      });
    });
  });
}
