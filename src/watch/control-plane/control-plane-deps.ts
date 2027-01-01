import { freemem } from "os";
import { resolvePreferences, writePreferences } from "../../../packages/mcps/src/shared/preferences-service.js";
import { resolveIsolationRoots } from "../../service-isolation/allowed-roots.js";
import { resolveCapabilityStates } from "../capabilities/capability-switches.js";
import { readClaudeSessions } from "../claude-sessions.js";
import { defaultCommandRunner } from "../command-runner.js";
import { createDefaultWatchServiceInstallDeps, findInstalledScheduler, installWatchService, uninstallWatchService } from "../install-service.js";
import { createServiceCommandRunner, runWithServiceGuard } from "../isolation/isolation-runtime.js";
import { resolveWatchPaths } from "../paths.js";
import { createServiceLoopLauncher } from "../service-loop-launcher.js";
import { WatchEventSource } from "../types.js";
import { createDefaultWatchTickDeps, runWatchTick } from "../watch-service.js";
import { ControlPlaneMode, type ControlPlaneDeps } from "./types.js";

/**
 * The control plane's real edges. Every program it starts goes through the
 * service's allowlist, except installing and removing the scheduled task,
 * which run the OS scheduler's own tools as `muggle watch install` does.
 */
export function createDefaultControlPlaneDeps(): ControlPlaneDeps {
  const paths = resolveWatchPaths();
  const platform = process.platform;
  const runCommand = createServiceCommandRunner(defaultCommandRunner, paths, process.env, WatchEventSource.Gui);
  const installDeps = createDefaultWatchServiceInstallDeps();
  const roots = resolveIsolationRoots();
  return {
    mode: ControlPlaneMode.Live,
    paths: paths,
    platform: platform,
    roots: roots,
    nowMs: () => Date.now(),
    runCommand: runCommand,
    launchServiceLoop: createServiceLoopLauncher(platform, runCommand),
    readPreferences: () => resolvePreferences(),
    writePreference: (preferenceKey, preferenceValue) => writePreferences({ [preferenceKey]: preferenceValue }),
    readFreeMemoryBytes: freemem,
    readSessions: () => readClaudeSessions(runCommand, paths.claudeSessionRegistryDir, true),
    findInstalledScheduler: () => findInstalledScheduler(installDeps),
    installService: () => installWatchService(installDeps, true),
    uninstallService: () => uninstallWatchService(installDeps),
    runTick: () =>
      runWithServiceGuard(
        paths,
        platform,
        () =>
          runWatchTick(
            createDefaultWatchTickDeps({
              isAutoReloadEnabled: true,
              isRecoveryEnabled: true,
              isRemoteControlKeptOn: true,
              isLimitResumeEnabled: true,
              isMcpRecoverEnabled: true,
              capabilities: resolveCapabilityStates(resolvePreferences()),
              isIsolated: true,
              source: WatchEventSource.Gui,
            }),
          ),
        WatchEventSource.Gui,
        roots,
      ),
  };
}
