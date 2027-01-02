import { BoardComponent, BoardMode } from "../types.js";

/** Every board API route starts here. */
export const BOARD_API_PREFIX = "/api/v1";

/** The cookie the board's token rides in once a page has loaded. */
export const BOARD_TOKEN_COOKIE_NAME = "muggle_board_token";

/** The header every board API call repeats the token in. */
export const BOARD_TOKEN_HEADER_NAME = "x-muggle-board-token";

/** The response header naming the mode a board answer was served in. */
export const BOARD_MODE_HEADER_NAME = "x-muggle-board-mode";

/** The page's own files, shipped beside the package's scripts. */
export const BOARD_PAGE_DIR = "scripts/muggle-board";

/** The component pages, by the path the browser asks for; each is the same template opened on its component. */
export const BOARD_COMPONENT_ROUTES: Readonly<Record<string, BoardComponent>> = {
  "/": BoardComponent.List,
  "/graph": BoardComponent.Graph,
  "/buckets": BoardComponent.Buckets,
  "/card": BoardComponent.Card,
};

/** The template every component page is rendered from. */
export const BOARD_PAGE_TEMPLATE_FILE = "index.html";

/** The page's static files, by the path the browser asks for. */
export const BOARD_STATIC_FILES: Readonly<Record<string, string>> = {
  "/board.css": "board.css",
  "/app.js": "app.js",
  "/api.mjs": "api.mjs",
  "/errors.mjs": "errors.mjs",
  "/format.mjs": "format.mjs",
  "/geometry.mjs": "geometry.mjs",
  "/render-list.mjs": "render-list.mjs",
  "/render-card.mjs": "render-card.mjs",
  "/render-graph.mjs": "render-graph.mjs",
  "/render-buckets.mjs": "render-buckets.mjs",
};

/** Markers in the template the server fills per page. */
export const BOARD_PAGE_PLACEHOLDERS = {
  token: "__MUGGLE_BOARD_TOKEN__",
  title: "__MUGGLE_BOARD_TITLE__",
  component: "__MUGGLE_BOARD_COMPONENT__",
  modeBanner: "__MUGGLE_BOARD_MODE_BANNER__",
} as const;

/** Each component window's title. */
export const BOARD_COMPONENT_TITLES: Readonly<Record<BoardComponent, string>> = {
  [BoardComponent.List]: "Workstream Board · List",
  [BoardComponent.Graph]: "Workstream Board · Graph",
  [BoardComponent.Buckets]: "Workstream Board · Buckets",
  [BoardComponent.Card]: "Workstream Board · Card",
};

/** The banner a fixture page shows, so sample data is never mistaken for this machine's sessions. */
export const BOARD_FIXTURE_BANNER =
  '<p class="mode-banner" id="mode-banner" role="note"><strong>FIXTURE</strong> Sample data only. Nothing on this page reads or changes your real sessions.</p>';

/** What a title reads in each mode. */
export const BOARD_MODE_TITLE_SUFFIXES: Readonly<Record<BoardMode, string>> = {
  [BoardMode.Live]: "",
  [BoardMode.Fixture]: " (FIXTURE)",
};

/**
 * The server stops this long after the last request. An open window polls
 * every few seconds, and a hidden one at least once a minute, so this only
 * fires once every window is closed: nothing keeps running after that.
 */
export const BOARD_DEFAULT_IDLE_TIMEOUT_MS = 3 * 60_000;

/** Window sizes the compact app window opens at. */
export const BOARD_APP_WINDOW_SIZE = { width: 440, height: 720 } as const;

/** The port the fixture board listens on when `--port` names none, so a recorded browser test finds it. */
export const BOARD_FIXTURE_DEFAULT_PORT = 47871;

/** Chromium-family browsers that open an address as a compact app window, by platform, in order of preference. */
export const APP_WINDOW_BROWSERS: Readonly<Record<string, readonly string[]>> = {
  win32: [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ],
  linux: ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"],
};
