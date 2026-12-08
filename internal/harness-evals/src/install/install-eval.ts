import path from "node:path";

import { MUGGLE_SERVER_NAME, VIBE_HOME_ENV_VAR } from "../../../../packages/mcps/src/shared/hosts/constants.js";
import { buildMuggleServerCommand, findHostEntry, resolveHostConfigPath } from "../../../../packages/mcps/src/shared/hosts/host-catalog.js";
import { buildServerEntry } from "../../../../packages/mcps/src/shared/hosts/host-config-writer.js";
import { HostConfigChange } from "../../../../packages/mcps/src/shared/hosts/types.js";
import type { IHostCatalogEntry, IHostConfigFile } from "../../../../packages/mcps/src/shared/hosts/types.js";
import { findHarnessDriver, resolveHarnessLevels } from "../drivers/registry.js";
import type { IHarnessDriver } from "../drivers/types.js";
import { EvalLevel } from "../types.js";
import { findListedServers, readConfiguredServers, renderSeedConfig } from "./config-servers.js";
import { EVALUATED_SERVER_NAMES, FOREIGN_SERVER_NAME, HARNESS_VALIDATOR_TIMEOUT_MS, MUGGLE_CLI_TIMEOUT_MS } from "./constants.js";
import { ConfigValidationMethod, InstallEvalOutcome } from "./types.js";
import type {
  ICommandRun,
  IInstallCheck,
  IInstallEvalOptions,
  IInstallEvalResult,
  IInstallEvalRuntime,
  IServerReadBack,
  IValidationChoice,
} from "./types.js";
import { checkBytesUnchanged, checkEntryShape, checkHostCommandChange, checkServerPresence, judgeInstallChecks } from "./verdict.js";

/**
 * The child environment that points every harness and Works at a throwaway home: HOME and USERPROFILE for the
 * home directory, XDG and APPDATA for the bases below it, and no VIBE_HOME so Mistral Vibe stays under it too.
 */
export function buildIsolatedEnvironment (baseEnvironment: NodeJS.ProcessEnv, isolatedHome: string): NodeJS.ProcessEnv {
  const isolatedEnvironment: NodeJS.ProcessEnv = {
    ...baseEnvironment,
    HOME: isolatedHome,
    USERPROFILE: isolatedHome,
    XDG_CONFIG_HOME: path.join(isolatedHome, ".config"),
    APPDATA: path.join(isolatedHome, "AppData", "Roaming"),
  };
  delete isolatedEnvironment[VIBE_HOME_ENV_VAR];
  return isolatedEnvironment;
}

/** How the run reads the config back: the harness's own CLI when it has one and it is installed, else a parse. */
export function chooseValidation (
  driver: IHarnessDriver,
  options: IInstallEvalOptions,
  runtime: IInstallEvalRuntime,
  childEnvironment: NodeJS.ProcessEnv,
): IValidationChoice {
  const configValidator = driver.configValidator;
  if (!configValidator) {
    return { method: ConfigValidationMethod.ConfigParse, note: "no harness command lists servers; validated by parsing the config" };
  }
  if (runtime.isExecutableOnPath(configValidator.executable, childEnvironment)) return { method: ConfigValidationMethod.HarnessCli };
  const installHint = driver.cliInstall ? ` (install: ${driver.cliInstall.command})` : "";
  if (options.isHarnessCliRequired) {
    return { method: ConfigValidationMethod.HarnessCli, failureDetail: `${configValidator.executable} is not installed${installHint}` };
  }
  return {
    method: ConfigValidationMethod.ConfigParse,
    note: `${configValidator.executable} is not installed${installHint}; fell back to parsing the config`,
  };
}

/** One Install run against a seeded config, with the side effects it needs. */
class InstallRun {
  constructor (
    private readonly catalogEntry: IHostCatalogEntry,
    private readonly configFile: IHostConfigFile,
    private readonly driver: IHarnessDriver,
    private readonly validationMethod: ConfigValidationMethod,
    private readonly configPath: string,
    private readonly childEnvironment: NodeJS.ProcessEnv,
    private readonly options: IInstallEvalOptions,
    private readonly runtime: IInstallEvalRuntime,
  ) {}

  runMuggleHostCommand (subcommand: string): ICommandRun {
    return this.runtime.runCommand({
      executable: process.execPath,
      args: [this.options.muggleCliPath, "host", subcommand, "--host", this.catalogEntry.id, "--json"],
      env: this.childEnvironment,
      timeoutMs: MUGGLE_CLI_TIMEOUT_MS,
    });
  }

  /** The evaluated servers the harness (or the parse) reads back from the config. */
  readBackServers (): IServerReadBack {
    const configValidator = this.driver.configValidator;
    if (this.validationMethod === ConfigValidationMethod.HarnessCli && configValidator) {
      const listingRun = this.runtime.runCommand({
        executable: configValidator.executable,
        args: configValidator.args,
        env: this.childEnvironment,
        timeoutMs: HARNESS_VALIDATOR_TIMEOUT_MS,
      });
      return {
        serverNames: findListedServers(`${listingRun.stdout}\n${listingRun.stderr}`, EVALUATED_SERVER_NAMES, configValidator.listedServerPattern),
        listingRun: listingRun,
      };
    }
    const configText = this.runtime.readTextFile(this.configPath);
    const configuredServers = configText === undefined ? undefined : readConfiguredServers(configText, this.configFile);
    return { serverNames: configuredServers ? [...configuredServers.keys()] : undefined };
  }

  checkWorksEntryShape (): IInstallCheck {
    const configText = this.runtime.readTextFile(this.configPath) ?? "";
    const writtenEntry = readConfiguredServers(configText, this.configFile)?.get(MUGGLE_SERVER_NAME);
    const expectedEntry = buildServerEntry(this.configFile.entryShape, buildMuggleServerCommand(this.catalogEntry.id));
    return checkEntryShape("Works' entry has the catalog's shape", writtenEntry, expectedEntry);
  }

  execute (): IInstallCheck[] {
    const checks: IInstallCheck[] = [];
    const firstInstall = this.runMuggleHostCommand("install");
    checks.push(checkHostCommandChange("first install adds Works", firstInstall, this.catalogEntry.id, HostConfigChange.Added));
    checks.push(checkServerPresence("after install, both servers are configured", this.readBackServers(), EVALUATED_SERVER_NAMES, []));
    if (this.validationMethod === ConfigValidationMethod.ConfigParse) checks.push(this.checkWorksEntryShape());

    const textAfterInstall = this.runtime.readTextFile(this.configPath);
    const secondInstall = this.runMuggleHostCommand("install");
    checks.push(checkHostCommandChange("second install reports unchanged", secondInstall, this.catalogEntry.id, HostConfigChange.Unchanged));
    checks.push(checkBytesUnchanged("second install leaves the file byte-identical", textAfterInstall, this.runtime.readTextFile(this.configPath)));

    const uninstall = this.runMuggleHostCommand("uninstall");
    checks.push(checkHostCommandChange("uninstall removes Works", uninstall, this.catalogEntry.id, HostConfigChange.Removed));
    checks.push(checkServerPresence("after uninstall, only the foreign server remains", this.readBackServers(), [FOREIGN_SERVER_NAME], [MUGGLE_SERVER_NAME]));
    return checks;
  }
}

function skippedResult (hostId: string, note: string): IInstallEvalResult {
  return { hostId: hostId, outcome: InstallEvalOutcome.Skipped, checks: [], note: note };
}

/**
 * Prove a harness accepts the config Works writes: in a throwaway home seeded with a foreign server, install,
 * read the config back (through the harness's own CLI when possible), reinstall, and uninstall.
 */
export function runInstallEval (hostId: string, options: IInstallEvalOptions, runtime: IInstallEvalRuntime): IInstallEvalResult {
  const catalogEntry = findHostEntry(hostId);
  const driver = findHarnessDriver(hostId);
  if (!catalogEntry || !driver) return skippedResult(hostId, "no harness driver for this host");
  if (!catalogEntry.configFile || !resolveHarnessLevels(driver).includes(EvalLevel.Install)) {
    return skippedResult(hostId, "Works reaches this harness through its plugin system, which has its own evals");
  }

  const isolatedHome = runtime.createIsolatedHome();
  try {
    const childEnvironment = buildIsolatedEnvironment(runtime.baseEnvironment, isolatedHome);
    const configPath = resolveHostConfigPath(catalogEntry, {
      homeDirectory: isolatedHome,
      platform: runtime.platform,
      env: childEnvironment,
    });
    if (!configPath) return skippedResult(hostId, "the catalog names no config path for this host");
    runtime.writeTextFile(configPath, renderSeedConfig(catalogEntry.configFile));

    const validationChoice = chooseValidation(driver, options, runtime, childEnvironment);
    if (validationChoice.failureDetail) {
      return {
        hostId: hostId,
        outcome: InstallEvalOutcome.Failed,
        validationMethod: validationChoice.method,
        checks: [{ description: "the harness CLI is installed", isPassed: false, detail: validationChoice.failureDetail }],
      };
    }

    const checks = new InstallRun(
      catalogEntry,
      catalogEntry.configFile,
      driver,
      validationChoice.method,
      configPath,
      childEnvironment,
      options,
      runtime,
    ).execute();
    return {
      hostId: hostId,
      outcome: judgeInstallChecks(checks),
      validationMethod: validationChoice.method,
      checks: checks,
      note: validationChoice.note,
    };
  } finally {
    runtime.removeIsolatedHome(isolatedHome);
  }
}
