import { readdirSync, readFileSync, rmSync } from "fs";
import { dirname, join, relative } from "path";
import { fileURLToPath } from "url";
import { afterEach, describe, expect, it } from "vitest";
import { MIN_FREE_MEMORY_BYTES_FOR_RESTART } from "../../../watch/capabilities/constants.js";
import { BYTES_PER_GB, DEFAULT_MIN_FREE_MEMORY_GB } from "../../../memory-wait/constants.js";
import { ConfinementLayer, ConfinementLevel, IsolationRefusalKind } from "../../../service-isolation/types.js";
import { buildIsolationAudit, describeConfinement } from "../../../watch/isolation/isolation-audit.js";
import { renderIsolationAudit } from "../../../watch/isolation/render-audit.js";
import { appendWatchEvents } from "../../../watch/ledger.js";
import { renderSystemdService } from "../../../watch/schedule-files.js";
import { WatchEventKind, WatchSchedulerKind } from "../../../watch/types.js";
import { makeTempDir } from "../fixtures.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const createdDirs: string[] = [];

afterEach(() => {
  for (const dir of createdDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sourceFilesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourceFilesUnder(join(dir, entry.name)) : entry.name.endsWith(".ts") ? [join(dir, entry.name)] : [],
  );
}

describe("describeConfinement", () => {
  it("claims only the code guard on Windows and says why the OS adds nothing", () => {
    const rows = describeConfinement("win32", WatchSchedulerKind.TaskScheduler);
    const levelOf = (layer: ConfinementLayer) => rows.find((row) => row.layer === layer)?.level;
    expect(levelOf(ConfinementLayer.FileAccess)).toBe(ConfinementLevel.CodeGuard);
    expect(levelOf(ConfinementLayer.ChildProcesses)).toBe(ConfinementLevel.CodeGuard);
    expect(levelOf(ConfinementLayer.OperatingSystem)).toBe(ConfinementLevel.NotEnforced);
    expect(rows.find((row) => row.layer === ConfinementLayer.RunAsUser)?.detail).toContain("limited run level");
  });

  it("marks the systemd unit's hardening unverified and cron and launchd as code guard only", () => {
    const osRow = (platform: NodeJS.Platform, scheduler: WatchSchedulerKind) =>
      describeConfinement(platform, scheduler).find((row) => row.layer === ConfinementLayer.OperatingSystem);
    expect(osRow("linux", WatchSchedulerKind.SystemdUser)?.level).toBe(ConfinementLevel.OsConfinedUnverified);
    expect(osRow("linux", WatchSchedulerKind.Cron)?.level).toBe(ConfinementLevel.NotEnforced);
    expect(osRow("darwin", WatchSchedulerKind.Launchd)?.level).toBe(ConfinementLevel.NotEnforced);
    expect(describeConfinement("linux", undefined).find((row) => row.layer === ConfinementLayer.OperatingSystem)?.detail).toContain("not installed");
  });
});

describe("buildIsolationAudit", () => {
  it("lists the roots, programs and the newest path and program refusals", () => {
    const watchDir = makeTempDir("isolation-audit");
    createdDirs.push(watchDir);
    appendWatchEvents(watchDir, [
      { at: "2026-12-30T10:00:00.000Z", kind: WatchEventKind.Respawned, subject: "session a" },
      { at: "2026-12-30T10:01:00.000Z", kind: WatchEventKind.GuardRefused, subject: "C:\\Users\\me\\.ssh\\id_ed25519", message: "read refused: outside" },
      { at: "2026-12-30T10:02:00.000Z", kind: WatchEventKind.ExecutableRefused, subject: "curl", message: "not on the allowlist" },
    ]);
    const audit = buildIsolationAudit("win32", undefined, [], watchDir);
    expect(audit.refusals.map((refusal) => [refusal.kind, refusal.subject])).toEqual([
      [IsolationRefusalKind.Path, "C:\\Users\\me\\.ssh\\id_ed25519"],
      [IsolationRefusalKind.Program, "curl"],
    ]);
    expect(audit.executables).toContain("gh");
    expect(audit.unguardedSteps.join(" ")).toContain("taste chat capture");
    expect(renderIsolationAudit(audit)).toContain("Recent refusals: 2");
  });
});

describe("scheduler entries", () => {
  it("registers the Windows task hidden, for the invoking user, at the limited run level, and never elevated", () => {
    // Windows runners check the script out with CRLF line ends.
    const script = readFileSync(join(REPO_ROOT, "scripts", "muggle-watch", "install-muggle-watch.ps1"), "utf-8").replace(/\r\n/g, "\n");
    expect(script).toMatch(/New-ScheduledTaskSettingsSet[^\n]*\n(?:[^\n]*`\n)*[^\n]*-Hidden/);
    expect(script).toContain("New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)");
    expect(script).toContain("-RunLevel Limited");
    expect(script).toContain("-Principal $taskPrincipal");
    expect(script).not.toMatch(/RunLevel Highest|-Verb RunAs|\brunas\b/i);
  });

  it("confines the systemd unit to the service's roots with the hardening a user unit allows", () => {
    const unit = renderSystemdService({
      launcherPath: "/home/me/.muggle-ai/watch/bin/muggle-watch-tick.sh",
      nodePath: "/usr/bin/node",
      muggleEntry: "/usr/lib/node_modules/@muggleai/works/bin/muggle.js",
      intervalSeconds: 120,
      readWritePaths: ["/home/me/.claude", "/home/me/.claude.json", "/home/me/.codex", "/home/me/.muggle-ai"],
    });
    for (const directive of ["NoNewPrivileges=yes", "PrivateTmp=yes", "ProtectSystem=strict", "ProtectHome=read-only"]) {
      expect(unit.split("\n")).toContain(directive);
    }
    expect(unit).toContain('ReadWritePaths="-/home/me/.claude" "-/home/me/.claude.json" "-/home/me/.codex" "-/home/me/.muggle-ai"');
  });

  it("adds no hardening to a unit that names no roots, which would leave the tick nowhere to write", () => {
    const unit = renderSystemdService({ launcherPath: "/l.sh", nodePath: "/n", muggleEntry: "/m.js", intervalSeconds: 120 });
    expect(unit).not.toContain("ProtectHome");
  });
});

describe("single sources", () => {
  it("derives the 2 GB restart threshold from the one memory constant", () => {
    expect(DEFAULT_MIN_FREE_MEMORY_GB).toBe(2);
    expect(MIN_FREE_MEMORY_BYTES_FOR_RESTART).toBe(DEFAULT_MIN_FREE_MEMORY_GB * BYTES_PER_GB);
    const redefinitions = sourceFilesUnder(join(REPO_ROOT, "src"))
      .filter((filePath) => !filePath.includes(`${join("src", "test")}`) && !filePath.endsWith(join("memory-wait", "constants.ts")))
      .filter((filePath) => /MIN_FREE[A-Z_]*GB\s*=|2\s*\*\s*1024\s*\*\*\s*3|2147483648/.test(readFileSync(filePath, "utf-8")))
      .map((filePath) => relative(REPO_ROOT, filePath));
    expect(redefinitions).toEqual([]);
  });

  it("routes every filesystem call of the watch through the path guard", () => {
    const rawImporters = sourceFilesUnder(join(REPO_ROOT, "src", "watch"))
      .filter((filePath) => /from "(node:)?fs(\/promises)?"/.test(readFileSync(filePath, "utf-8")))
      .map((filePath) => relative(join(REPO_ROOT, "src", "watch"), filePath).replace(/\\/g, "/"));
    // The control plane reads its own page files once, before any request, from the read-only package root.
    expect(rawImporters).toEqual(["control-plane/control-plane-server.ts"]);
  });
});
