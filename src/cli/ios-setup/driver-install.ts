/** Installs the pinned simulator driver into Muggle's folder, all of it or none of it. */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { calculateFileChecksum } from "../../../packages/mcps/src/shared/checksum.js";
import {
  getIosToolchainLayout,
  getIosToolchainPaths,
  type IPinnedDownload,
} from "../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { describeCommandExit } from "../local-setup/local-setup-steps.js";
import type { ICommandRequest } from "../local-setup/local-setup-types.js";

import {
  CLIENT_LAUNCHER_SCRIPT,
  DRIVER_COMMAND_TIMEOUT_MS,
  PARTIAL_TOOLCHAIN_PATTERN,
  SAFE_ARCHIVE_ENTRY_PATTERN,
  TAR_EXECUTABLE,
} from "./ios-setup-constants.js";
import type { IDriverInstallTools } from "./ios-setup-types.js";

async function runOrThrow(
  tools: IDriverInstallTools,
  purpose: string,
  request: Omit<ICommandRequest, "timeoutMs">,
): Promise<string> {
  const outcome = await tools.runCommand({ ...request, timeoutMs: DRIVER_COMMAND_TIMEOUT_MS });
  if (outcome.exitCode !== 0) {
    throw new Error(`${purpose} failed (${describeCommandExit(outcome)}).`);
  }
  return outcome.stdout;
}

async function downloadVerified(tools: IDriverInstallTools, pin: IPinnedDownload, directory: string): Promise<string> {
  const filePath = path.join(directory, path.posix.basename(new URL(pin.sourceUrl).pathname));
  await tools.downloadFile(pin.sourceUrl, filePath);
  const sha256 = await calculateFileChecksum(filePath);
  if (sha256 !== pin.sha256) {
    fs.rmSync(filePath, { force: true });
    throw new Error(`${pin.name} ${pin.version} did not match its pinned checksum (got ${sha256}), so it was deleted.`);
  }
  return filePath;
}

function assertLinksStayInside(directory: string, rootDirectory: string): void {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      const target = path.resolve(directory, fs.readlinkSync(entryPath));
      if (!target.startsWith(rootDirectory + path.sep)) {
        throw new Error(`The archive links outside its folder: ${entry.name}.`);
      }
    } else if (entry.isDirectory()) {
      assertLinksStayInside(entryPath, rootDirectory);
    }
  }
}

async function extractArchive(tools: IDriverInstallTools, archivePath: string, directory: string): Promise<void> {
  const list = (flag: string): Promise<string> =>
    runOrThrow(tools, "Reading an archive", { command: TAR_EXECUTABLE, args: [flag, archivePath] });
  const names = (await list("-tzf")).split("\n").filter(Boolean);
  const entries = (await list("-tvzf")).split("\n").filter(Boolean);
  const hasUnsafeName = names.some((name) => name.startsWith("/") || name.split("/").includes(".."));
  if (hasUnsafeName || !entries.every((entry) => SAFE_ARCHIVE_ENTRY_PATTERN.test(entry))) {
    throw new Error(`${path.basename(archivePath)} holds an unsafe entry, so it was not unpacked.`);
  }
  fs.mkdirSync(directory);
  await runOrThrow(tools, "Unpacking an archive", { command: TAR_EXECUTABLE, args: ["-xzf", archivePath, "-C", directory] });
  assertLinksStayInside(directory, directory);
}

function isProcessRunning(processId: number): boolean {
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Deletes what installs that were killed left behind. */
export function removeAbandonedPartials(directory: string): void {
  for (const name of fs.readdirSync(directory)) {
    const processId = PARTIAL_TOOLCHAIN_PATTERN.exec(name)?.[1];
    if (processId !== undefined && !isProcessRunning(Number(processId))) {
      fs.rmSync(path.join(directory, name), { recursive: true, force: true });
    }
  }
}

async function buildToolchain(tools: IDriverInstallTools, directory: string): Promise<void> {
  const downloadsDirectory = path.join(directory, "downloads");
  const unpackedPythonDirectory = path.join(directory, "unpacked-python");
  const layout = getIosToolchainLayout(directory);
  fs.mkdirSync(downloadsDirectory, { recursive: true });

  const companionArchive = await downloadVerified(tools, tools.pins.companion, downloadsDirectory);
  const pythonArchive = await downloadVerified(tools, tools.pins.python, downloadsDirectory);
  const wheels: string[] = [];
  for (const pin of [tools.pins.client, ...tools.pins.clientDependencies]) {
    wheels.push(await downloadVerified(tools, pin, downloadsDirectory));
  }

  await extractArchive(tools, companionArchive, layout.driverDirectory);
  await extractArchive(tools, pythonArchive, unpackedPythonDirectory);
  fs.renameSync(path.join(unpackedPythonDirectory, "python"), layout.pythonDirectory);

  await runOrThrow(tools, "Installing the driver's client", {
    command: layout.pythonExecutable,
    args: ["-I", "-m", "pip", "--isolated", "install", "--no-index", "--no-deps", "--no-cache-dir", "--disable-pip-version-check", ...wheels],
    // Even isolated, pip reads the machine-wide config, which could add an index or move the install.
    env: { ...process.env, PIP_CONFIG_FILE: os.devNull },
  });
  fs.writeFileSync(layout.clientExecutable, CLIENT_LAUNCHER_SCRIPT, { mode: 0o755 });
  fs.accessSync(layout.companionExecutable, fs.constants.X_OK);
  await runOrThrow(tools, "Starting the driver's client", { command: layout.clientExecutable, args: ["--help"] });

  fs.rmSync(downloadsDirectory, { recursive: true });
  fs.rmSync(unpackedPythonDirectory, { recursive: true });
}

/** Builds in a folder of this process's own and moves it into place last, so a partial install is never found. */
export async function installDriver(tools: IDriverInstallTools): Promise<void> {
  const { toolchainDirectory } = getIosToolchainPaths(tools.dataDirectory, tools.pins);
  const partialDirectory = `${toolchainDirectory}.partial-${process.pid}`;
  const toolchainsDirectory = path.dirname(toolchainDirectory);
  fs.mkdirSync(toolchainsDirectory, { recursive: true });
  removeAbandonedPartials(toolchainsDirectory);
  try {
    fs.rmSync(partialDirectory, { recursive: true, force: true });
    await buildToolchain(tools, partialDirectory);
    fs.rmSync(toolchainDirectory, { recursive: true, force: true });
    fs.renameSync(partialDirectory, toolchainDirectory);
  } finally {
    fs.rmSync(partialDirectory, { recursive: true, force: true });
  }
}
