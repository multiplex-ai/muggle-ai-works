import { readFileSync, rmSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { WatchCapability } from "../../../watch/capabilities/types.js";
import { PAGE_FILES } from "../../../watch/control-plane/constants.js";
import { readControlPlaneOverview, readSessionRows } from "../../../watch/control-plane/control-plane-service.js";
import { appendWatchEvents, writeWatchSnapshot } from "../../../watch/ledger.js";
import { writeRegister } from "../../../watch/register/register-store.js";
import { SessionHealth } from "../../../watch/register/types.js";
import { ClaudeProcessStatus, WatchEventKind, WorkSessionAgent } from "../../../watch/types.js";
import { fixtureDeps, fixtureSession, fixtureSnapshot } from "./control-plane-fixtures.js";

const PAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "scripts", "muggle-watch", "control-plane");
const createdDirs: string[] = [];

type PanelRenderer = (...args: unknown[]) => string;
let render: Record<string, PanelRenderer>;

beforeAll(async () => {
  render = (await import(pathToFileURL(join(PAGE_DIR, "render.mjs")).href)) as Record<string, PanelRenderer>;
});

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixtureOverview() {
  const sessions = [
    fixtureSession("idle-session-01", { cwd: "/repo", remoteControlSessionId: "rc-1" }),
    fixtureSession("busy-session-01", { processStatus: ClaudeProcessStatus.Busy }),
    fixtureSession("offline-sess-01", { pid: undefined, turnStatus: undefined, processStatus: undefined, name: "<img src=x onerror=alert(1)>" }),
  ];
  const fixture = fixtureDeps(sessions);
  createdDirs.push(fixture.root);
  writeWatchSnapshot(fixture.paths.watchDir, fixtureSnapshot(sessions));
  appendWatchEvents(fixture.paths.watchDir, [
    { at: "2026-12-30T11:00:00.000Z", kind: WatchEventKind.Respawned, subject: "session a" },
    { at: "2026-12-30T11:01:00.000Z", kind: WatchEventKind.GuardRefused, subject: "/home/me/.ssh/id_ed25519", message: "read refused" },
  ]);
  return readControlPlaneOverview(fixture.deps);
}

describe("control plane page files", () => {
  it("load nothing from outside: no external URLs, no CDN, no web fonts, no inline script", () => {
    for (const fileName of Object.values(PAGE_FILES)) {
      const text = readFileSync(join(PAGE_DIR, fileName), "utf-8");
      expect(text, fileName).not.toMatch(/https?:\/\//);
      expect(text, fileName).not.toMatch(/@import|@font-face|fonts\.googleapis|cdn\./i);
    }
    const page = readFileSync(join(PAGE_DIR, "index.html"), "utf-8");
    expect(page).not.toMatch(/<script>(?!<\/script>)|<script(?![^>]*\bsrc=)[^>]*>[^<]/);
    expect(page).toContain('<html lang="en">');
    expect(page).toContain('role="status"');
  });

  it("styles both light and dark", () => {
    const styles = readFileSync(join(PAGE_DIR, "styles.css"), "utf-8");
    expect(styles).toContain("@media (prefers-color-scheme: dark)");
    expect(styles).toContain(":focus-visible");
  });
});

describe("control plane panels", () => {
  it("render the service panel with install, uninstall and run-one-tick controls", () => {
    const overview = fixtureOverview();
    const html = render.renderServicePanel({ ...overview.service, isInstalled: true, scheduler: "systemd-user" }, false);
    expect(html).toContain('data-action="uninstall"');
    expect(html).toContain('data-action="tick"');
    expect(render.renderServicePanel(overview.service, true)).toContain("Pass running");
  });

  it("render the uninstall confirmation on the page, never through a browser dialog", () => {
    const overview = fixtureOverview();
    const installed = { ...overview.service, isInstalled: true, scheduler: "systemd-user" };
    expect(render.renderServicePanel(installed, false)).not.toContain('data-action="uninstall-confirm"');
    const pending = render.renderServicePanel(installed, false, true);
    expect(pending).toContain('data-action="uninstall-confirm"');
    expect(pending).toContain('data-action="uninstall-cancel"');
    expect(pending).not.toContain('data-action="uninstall"');
    const appScript = readFileSync(join(PAGE_DIR, "app.js"), "utf-8");
    expect(appScript).not.toMatch(/\b(confirm|alert|prompt)\(/);
  });

  it("render one switch per capability with the before and after of the last change", () => {
    const overview = fixtureOverview();
    const html = render.renderCapabilitiesPanel(overview.capabilities, { capability: "alignTitles", previousValue: "ask", resultingValue: "always" });
    expect(html.match(/data-action="switch"/g)).toHaveLength(Object.values(WatchCapability).length);
    expect(html).toContain("ask &rarr; always");
  });

  it("render the sessions table with restart disabled for busy sessions and names escaped", () => {
    const overview = fixtureOverview();
    const html = render.renderSessionsPanel(overview.sessions);
    expect(html).toContain("activity-busy");
    expect(html).toContain("activity-offline");
    expect(html).toMatch(/data-session="busy-ses" disabled/);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("render each session's health with its reason, and a dash before the register knows it", () => {
    const fixture = fixtureDeps();
    createdDirs.push(fixture.root);
    const sessions = [fixtureSession("idle-session-01"), fixtureSession("busy-session-01")];
    writeRegister(fixture.paths.watchDir, {
      entries: [
        { agent: WorkSessionAgent.Claude, sessionId: "idle-session-01", watchers: [], isParked: false, health: SessionHealth.Slacking, healthReason: 'work left "quoted"' },
      ],
      dismissedAtTurnMs: {},
      accountUsage: [],
    });
    const rows = readSessionRows(fixture.deps, fixtureSnapshot(sessions));
    expect(rows.map((row) => [row.health, row.healthReason])).toEqual([[SessionHealth.Slacking, 'work left "quoted"'], [undefined, undefined]]);
    const html = render.renderSessionsPanel(rows);
    expect(html).toContain('<th scope="col">Health</th>');
    expect(html).toContain("health-slacking");
    expect(html).toContain("work left &quot;quoted&quot;");
  });

  it("render pull requests with arm under owner only where an owner is known", () => {
    const overview = fixtureOverview();
    const html = render.renderPullRequestsPanel(overview.pullRequests);
    expect(html.match(/data-action="arm"/g)).toHaveLength(1);
    expect(html).toContain('data-url="https://github.com/o/r/pull/7"');
  });

  it("render the local E2E panel free and held", () => {
    const overview = fixtureOverview();
    expect(render.renderLocalE2ePanel(overview.localE2e)).toContain("Free.");
    const held = {
      ...overview.localE2e,
      activity: "idle",
      isOccupiedIdle: true,
      holder: { label: "csv export", pids: [4100], since: "2026-12-30T11:00:00.000Z", quietSince: "2026-12-30T11:10:00.000Z", runCount: 0 },
    };
    expect(render.renderLocalE2ePanel(held)).toContain("occupied idle");
  });

  it("render the audit with roots, levels and recent refusals", () => {
    const overview = fixtureOverview();
    const html = render.renderAuditPanel(overview.audit);
    expect(html).toContain("code-guard");
    expect(html).toContain("/home/me/.ssh/id_ed25519");
  });

  it("render the events newest first with a kind filter", () => {
    const overview = fixtureOverview();
    const html = render.renderEventsPanel(overview.events, overview.eventKinds, "guard-refused");
    expect(html).toContain('<option value="guard-refused" selected>');
    expect(html.indexOf("guard-refused</td>")).toBeLessThan(html.indexOf("respawned</td>"));
    expect(render.renderOverview(overview, undefined, "")).toContain('id="local-e2e-panel"');
  });
});

describe("muggle watch ui", () => {
  it("prints the address and opens no browser unless --open is passed", async () => {
    vi.resetModules();
    const opened: string[] = [];
    const stop = vi.fn(async () => undefined);
    vi.doMock("../../../watch/control-plane/browser-launcher.js", () => ({ openInBrowser: (url: string) => opened.push(url) }));
    vi.doMock("../../../watch/control-plane/control-plane-deps.js", () => ({ createDefaultControlPlaneDeps: () => ({}) }));
    vi.doMock("../../../watch/control-plane/control-plane-state.js", () => ({
      writeControlPlaneState: vi.fn(),
      clearControlPlaneState: vi.fn(),
      readControlPlaneState: vi.fn(),
    }));
    vi.doMock("../../../watch/control-plane/control-plane-server.js", () => ({
      loadPageFiles: () => new Map(),
      startControlPlane: async () => ({ url: "http://127.0.0.1:4100/?token=t", port: 4100, token: "t", stop: stop, closed: Promise.resolve() }),
    }));
    const writes: string[] = [];
    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    const { watchUiCommand } = await import("../../../cli/watch-service-commands.js");
    await watchUiCommand({});
    expect(opened).toEqual([]);
    expect(writes.join("")).toContain("muggle watch ui: http://127.0.0.1:4100/?token=t");
    await watchUiCommand({ open: true });
    expect(opened).toEqual(["http://127.0.0.1:4100/?token=t"]);
    writeSpy.mockRestore();
    vi.doUnmock("../../../watch/control-plane/browser-launcher.js");
    vi.doUnmock("../../../watch/control-plane/control-plane-deps.js");
    vi.doUnmock("../../../watch/control-plane/control-plane-state.js");
    vi.doUnmock("../../../watch/control-plane/control-plane-server.js");
  });
});
