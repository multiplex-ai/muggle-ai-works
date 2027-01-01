import {
  AUDIT_REFUSAL_COUNT,
  CHILD_ENV_PASSTHROUGH_KEYS,
  CHILD_ENV_PASSTHROUGH_PREFIXES,
  SERVICE_EXECUTABLE_ALLOWLIST,
  UNGUARDED_TICK_STEPS,
} from "../../service-isolation/constants.js";
import {
  ConfinementLayer,
  ConfinementLevel,
  IsolationRefusalKind,
  type ConfinementRow,
  type IsolationAudit,
  type IsolationRefusalRecord,
  type IsolationRoot,
} from "../../service-isolation/types.js";
import { readRecentWatchEvents } from "../ledger.js";
import { WatchEventKind, WatchSchedulerKind } from "../types.js";
import { REFUSAL_EVENT_KINDS } from "./constants.js";

function operatingSystemRow(platform: NodeJS.Platform, scheduler: WatchSchedulerKind | undefined): ConfinementRow {
  const row = (level: ConfinementLevel, detail: string): ConfinementRow => ({ layer: ConfinementLayer.OperatingSystem, level: level, detail: detail });
  if (scheduler === undefined) return row(ConfinementLevel.NotEnforced, "the service is not installed");
  if (scheduler === WatchSchedulerKind.SystemdUser) {
    return row(
      ConfinementLevel.OsConfinedUnverified,
      "systemd user unit with ProtectSystem=strict, ProtectHome=read-only, ReadWritePaths for the roots, NoNewPrivileges and PrivateTmp; " +
        "written by the installer, not verified on a Linux host by the build",
    );
  }
  if (platform === "win32") {
    return row(
      ConfinementLevel.NotEnforced,
      "Windows offers an unprivileged task no per-folder confinement; a restricted token or AppContainer would add it",
    );
  }
  return row(ConfinementLevel.NotEnforced, `${scheduler} runs the tick with no sandbox; the code guard is the file confinement`);
}

function runAsUserRow(scheduler: WatchSchedulerKind | undefined): ConfinementRow {
  const detail =
    scheduler === WatchSchedulerKind.TaskScheduler
      ? "a hidden task for the invoking user at the limited run level, as the installer registers it; never elevated"
      : "the invoking user's own scheduler entry; never elevated";
  return { layer: ConfinementLayer.RunAsUser, level: ConfinementLevel.OsConfinedUnverified, detail: detail };
}

/** How each isolation layer is enforced on this platform under its installed scheduler, worded so nothing is overstated. */
export function describeConfinement(platform: NodeJS.Platform, scheduler: WatchSchedulerKind | undefined): ConfinementRow[] {
  return [
    {
      layer: ConfinementLayer.FileAccess,
      level: ConfinementLevel.CodeGuard,
      detail: "every file call of the watch pass is checked against the roots after links, junctions and .. are resolved",
    },
    {
      layer: ConfinementLayer.ChildProcesses,
      level: ConfinementLevel.CodeGuard,
      detail:
        "only allowlisted programs, with a trimmed environment, started from the Muggle data dir; " +
        "claude restarts and trust probes start in the session's own folder, as Claude requires",
    },
    runAsUserRow(scheduler),
    operatingSystemRow(platform, scheduler),
  ];
}

/** The newest path and program refusals in the ledger, oldest first. */
export function readIsolationRefusals(watchDir: string, limit: number = AUDIT_REFUSAL_COUNT): IsolationRefusalRecord[] {
  return readRecentWatchEvents(watchDir, limit, REFUSAL_EVENT_KINDS).map((event) => ({
    at: event.at,
    kind: event.kind === WatchEventKind.GuardRefused ? IsolationRefusalKind.Path : IsolationRefusalKind.Program,
    subject: event.subject ?? "",
    detail: event.message ?? "",
  }));
}

/**
 * Everything `muggle watch audit` prints: the roots, the program allowlist,
 * the environment a child keeps, how each layer is enforced, the last
 * refusals, and the tick steps that run outside the guard.
 */
export function buildIsolationAudit(
  platform: NodeJS.Platform,
  scheduler: WatchSchedulerKind | undefined,
  roots: IsolationRoot[],
  watchDir: string,
): IsolationAudit {
  return {
    platform: platform,
    roots: roots,
    executables: SERVICE_EXECUTABLE_ALLOWLIST,
    environmentKeys: CHILD_ENV_PASSTHROUGH_KEYS,
    environmentPrefixes: CHILD_ENV_PASSTHROUGH_PREFIXES,
    confinement: describeConfinement(platform, scheduler),
    refusals: readIsolationRefusals(watchDir),
    unguardedSteps: [...UNGUARDED_TICK_STEPS],
  };
}
