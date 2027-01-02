import { createServer, type IncomingMessage, type ServerResponse } from "http";
import { readFileSync } from "fs";
import { extname, join } from "path";
import { JSON_CONTENT_TYPE, LOOPBACK_ADDRESS, PAGE_CONTENT_TYPES, SECURITY_HEADERS, TOKEN_QUERY_NAME } from "../../watch/control-plane/constants.js";
import {
  createControlPlaneToken,
  isAllowedOrigin,
  isApiRequestAuthorized,
  isLoopbackHost,
  isTokenMatch,
  tokenCookieHeader,
  tokenCookieOf,
} from "../../watch/control-plane/control-plane-security.js";
import { readRequestBody } from "../../watch/control-plane/control-plane-server.js";
import type { RunningControlPlane } from "../../watch/control-plane/types.js";
import type { FixtureAdvance } from "../fixture/types.js";
import { boardErrorBody } from "../board-error.js";
import { BoardErrorCode, BoardMode, type BoardService } from "../types.js";
import { handleBoardApiRequest } from "./board-api.js";
import {
  BOARD_API_PREFIX,
  BOARD_COMPONENT_ROUTES,
  BOARD_COMPONENT_TITLES,
  BOARD_FIXTURE_BANNER,
  BOARD_MODE_HEADER_NAME,
  BOARD_MODE_TITLE_SUFFIXES,
  BOARD_PAGE_PLACEHOLDERS,
  BOARD_PAGE_TEMPLATE_FILE,
  BOARD_STATIC_FILES,
  BOARD_TOKEN_COOKIE_NAME,
  BOARD_TOKEN_HEADER_NAME,
} from "./constants.js";

/** The board page's files read once at start, so serving them touches no disk: the template and each static file by route. */
export function loadBoardPageFiles(pageDir: string): Map<string, string> {
  const files = new Map<string, string>([[BOARD_PAGE_TEMPLATE_FILE, readFileSync(join(pageDir, BOARD_PAGE_TEMPLATE_FILE), "utf-8")]]);
  for (const [route, fileName] of Object.entries(BOARD_STATIC_FILES)) files.set(route, readFileSync(join(pageDir, fileName), "utf-8"));
  return files;
}

/**
 * Start the board on a loopback port, a free one unless `port` names one.
 * Security is the control plane's: loopback host and own-origin checks, the
 * printed URL's token traded once for a cookie, and every API call repeating
 * it in a header. The server stops after `idleTimeoutMs` with no request, on
 * `stop()`, or on the page's shutdown call.
 */
export function startBoardServer(options: {
  service: BoardService;
  mode: BoardMode;
  pageFiles: Map<string, string>;
  idleTimeoutMs: number;
  token?: string;
  port?: number;
  /** A fixture board's sample-update step; a live board has none. */
  advanceFixture?: () => FixtureAdvance;
}): Promise<RunningControlPlane> {
  const token = options.token ?? createControlPlaneToken();
  const tokenNames = { cookieName: BOARD_TOKEN_COOKIE_NAME, headerName: BOARD_TOKEN_HEADER_NAME };
  const template = options.pageFiles.get(BOARD_PAGE_TEMPLATE_FILE) ?? "";
  const send = (response: ServerResponse, status: number, contentType: string, body: string, extraHeaders: Record<string, string> = {}): void => {
    response.writeHead(status, { ...SECURITY_HEADERS, [BOARD_MODE_HEADER_NAME]: options.mode, "Content-Type": contentType, ...extraHeaders });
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
    if (!isLoopbackHost(request.headers.host, port)) return sendJson(response, 421, boardErrorBody(BoardErrorCode.WrongHost));
    const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
    if (!isAllowedOrigin(origin, port)) return sendJson(response, 403, boardErrorBody(BoardErrorCode.WrongOrigin));
    const url = new URL(request.url ?? "/", `http://${LOOPBACK_ADDRESS}:${port}`);

    if (url.pathname.startsWith(`${BOARD_API_PREFIX}/`)) {
      if (!isApiRequestAuthorized(request.headers, token, tokenNames)) return sendJson(response, 401, boardErrorBody(BoardErrorCode.TokenRequired));
      let body: unknown;
      if (request.method === "POST") {
        if (!(request.headers["content-type"] ?? "").startsWith("application/json")) return sendJson(response, 415, boardErrorBody(BoardErrorCode.BodyNotJson));
        try {
          const text = await readRequestBody(request);
          body = text === "" ? {} : JSON.parse(text);
        } catch {
          return sendJson(response, 400, boardErrorBody(BoardErrorCode.BodyUnreadable));
        }
      }
      if (request.method === "POST" && url.pathname === `${BOARD_API_PREFIX}/shutdown`) {
        sendJson(response, 200, { isDone: true });
        void stop();
        return;
      }
      const apiAnswer = handleBoardApiRequest({ method: request.method ?? "GET", path: url.pathname, query: url.searchParams, body: body }, options.service, options.advanceFixture);
      return sendJson(response, apiAnswer.status, apiAnswer.body);
    }

    if (request.method !== "GET") return sendJson(response, 405, boardErrorBody(BoardErrorCode.MethodNotAllowed, { method: request.method ?? "" }));
    const component = BOARD_COMPONENT_ROUTES[url.pathname];
    const staticFile = options.pageFiles.get(url.pathname);
    if (component === undefined && (staticFile === undefined || !(url.pathname in BOARD_STATIC_FILES))) return sendJson(response, 404, boardErrorBody(BoardErrorCode.RouteNotFound, { path: url.pathname }));
    if (component !== undefined && isTokenMatch(url.searchParams.get(TOKEN_QUERY_NAME) ?? undefined, token)) {
      // The token leaves the address bar at once; from here on it rides only in the cookie.
      url.searchParams.delete(TOKEN_QUERY_NAME);
      return send(response, 303, "text/plain", "", { Location: `${url.pathname}${url.search}`, "Set-Cookie": tokenCookieHeader(token, BOARD_TOKEN_COOKIE_NAME) });
    }
    if (!isTokenMatch(tokenCookieOf(request.headers.cookie, BOARD_TOKEN_COOKIE_NAME), token)) return send(response, 401, "text/plain", "open the address muggle board printed");
    if (component === undefined) return send(response, 200, PAGE_CONTENT_TYPES[extname(BOARD_STATIC_FILES[url.pathname])] ?? "text/plain", staticFile ?? "");
    const page = template
      .replaceAll(BOARD_PAGE_PLACEHOLDERS.token, token)
      .replaceAll(BOARD_PAGE_PLACEHOLDERS.title, `${BOARD_COMPONENT_TITLES[component]}${BOARD_MODE_TITLE_SUFFIXES[options.mode]}`)
      .replaceAll(BOARD_PAGE_PLACEHOLDERS.component, component)
      .replaceAll(BOARD_PAGE_PLACEHOLDERS.modeBanner, options.mode === BoardMode.Fixture ? BOARD_FIXTURE_BANNER : "");
    send(response, 200, PAGE_CONTENT_TYPES[".html"], page);
  }

  return new Promise((resolveStart, rejectStart) => {
    server.once("error", rejectStart);
    server.listen({ port: options.port ?? 0, host: LOOPBACK_ADDRESS }, () => {
      const address = server.address();
      port = typeof address === "object" && address !== null ? address.port : 0;
      armIdleTimer();
      resolveStart({ url: `http://${LOOPBACK_ADDRESS}:${port}/?${TOKEN_QUERY_NAME}=${token}`, port: port, token: token, stop: stop, closed: closed });
    });
  });
}
