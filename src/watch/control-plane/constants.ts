import { ControlPlaneMode } from "./types.js";

/** The only address the control plane binds. */
export const LOOPBACK_ADDRESS = "127.0.0.1";

/** Host names a request may name: the loopback address and `localhost`. */
export const LOOPBACK_HOST_NAMES: readonly string[] = ["127.0.0.1", "localhost"];

/** Every API route starts here. */
export const API_PREFIX = "/api/v1";

/** The cookie the token rides in once the page has loaded. */
export const TOKEN_COOKIE_NAME = "muggle_watch_token";

/** The header every API call repeats the token in, which another site's page cannot set. */
export const TOKEN_HEADER_NAME = "x-muggle-watch-token";

/** The query parameter of the printed URL that hands the browser its token. */
export const TOKEN_QUERY_NAME = "token";

/** Random bytes in one start's token. */
export const TOKEN_BYTES = 32;

/** Milliseconds in a minute, for `--idle-minutes`. */
export const MS_PER_MINUTE = 60_000;

/** The server stops after this long with no request. */
export const DEFAULT_IDLE_TIMEOUT_MS = 30 * MS_PER_MINUTE;

/** Events the events panel lists. */
export const CONTROL_PLANE_EVENT_LIMIT = 100;

/** Largest request body the API reads. */
export const MAX_REQUEST_BODY_BYTES = 16 * 1024;

/** The state file `--stop` reads, in the watch dir. */
export const CONTROL_PLANE_STATE_FILE = "control-plane.json";

/** The page's own files, shipped beside the watch scripts. */
export const CONTROL_PLANE_PAGE_DIR = "scripts/muggle-watch/control-plane";

/** The marker in `index.html` the server replaces with this start's token. */
export const PAGE_TOKEN_PLACEHOLDER = "__MUGGLE_WATCH_TOKEN__";

/** The marker in `index.html` the server replaces with the page title for its mode. */
export const PAGE_TITLE_PLACEHOLDER = "__MUGGLE_WATCH_TITLE__";

/** The marker in `index.html` the server replaces with the fixture banner, or nothing in live mode. */
export const PAGE_MODE_BANNER_PLACEHOLDER = "__MUGGLE_WATCH_MODE_BANNER__";

/** The response header every answer carries, naming the mode it was served in. */
export const MODE_HEADER_NAME = "x-muggle-watch-mode";

/** Content types of the page's files, by extension. */
export const PAGE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
};

/** The API's content type. */
export const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

/** The page's files, by the path the browser asks for. */
export const PAGE_FILES: Readonly<Record<string, string>> = {
  "/": "index.html",
  "/styles.css": "styles.css",
  "/app.js": "app.js",
  "/render.mjs": "render.mjs",
};

/**
 * Headers every response carries: no framing, no sniffing, no referrer, and a
 * policy that lets the page load nothing but its own files and call nothing
 * but its own API.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

/** The page title in each mode. */
export const PAGE_TITLES: Readonly<Record<ControlPlaneMode, string>> = {
  [ControlPlaneMode.Live]: "Muggle Watch",
  [ControlPlaneMode.Fixture]: "Muggle Watch (FIXTURE)",
};

/** The banner a fixture page shows under its heading, so sample data is never mistaken for the real service. */
export const FIXTURE_PAGE_BANNER =
  '<p class="mode-banner" id="mode-banner" role="note"><strong>FIXTURE</strong> Sample data only. Nothing on this page reaches your real sessions, preferences or service.</p>';

/** What `--token` must look like: at least 32 URL-safe characters, as long as a generated token's entropy calls for. */
export const SUPPLIED_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,}$/;

/** The lowest port `--port` takes: below it a port needs raised rights. */
export const MIN_SUPPLIED_PORT = 1024;

/** The highest TCP port. */
export const MAX_PORT = 65535;
