import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  getIosToolchainPaths,
  type IIosToolchainPins,
  type IPinnedDownload,
} from "../../../../packages/mcps/src/shared/ios-toolchain/index.js";
import { installDriver } from "../../../cli/ios-setup/driver-install.js";
import type { IDriverInstallTools } from "../../../cli/ios-setup/ios-setup-types.js";
import { runExternalCommand } from "../../../cli/local-setup/local-setup-dependencies.js";
import type { ICommandRequest } from "../../../cli/local-setup/local-setup-types.js";

const isPosix = process.platform !== "win32";

let sandbox: string;
let dataDirectory: string;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "muggle ios driver "));
  dataDirectory = path.join(sandbox, "data dir");
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function pin(name: string, contents: Buffer): IPinnedDownload {
  return {
    name: name,
    version: "1.0.0",
    sourceUrl: `https://example.com/${name}`,
    sha256: createHash("sha256").update(contents).digest("hex"),
    sizeBytes: contents.length,
  };
}

const PYTHON_STUB = `#!/bin/sh
case "$*" in
  *"pip"*) exit 0 ;;
esac
echo "companion=$IDB_COMPANION_PATH remote=$IDB_COMPANION"
for argument in "$@"; do echo "arg=$argument"; done
`;

interface IFixture {
  tools: IDriverInstallTools;
  commands: ICommandRequest[];
  downloads: string[];
  served: Map<string, Buffer>;
}

/** Real archives and a real tar; only the network and Python are stand-ins. */
function createFixture(addToPythonArchive: (directory: string) => void = () => undefined): IFixture {
  const pack = (name: string, fill: (directory: string) => void): Buffer => {
    const source = path.join(sandbox, `${name}-source`);
    fs.mkdirSync(source, { recursive: true });
    fill(source);
    const archive = path.join(sandbox, `${name}.tar.gz`);
    execFileSync("tar", ["-czf", archive, "-C", source, "."]);
    return fs.readFileSync(archive);
  };
  const companion = pack("companion", (directory) => {
    fs.writeFileSync(path.join(directory, "idb_companion"), "#!/bin/sh\n", { mode: 0o755 });
    fs.mkdirSync(path.join(directory, "Resources"));
    fs.writeFileSync(path.join(directory, "Resources", "shim.dylib"), "shim");
  });
  const python = pack("python", (directory) => {
    fs.mkdirSync(path.join(directory, "python", "bin"), { recursive: true });
    fs.writeFileSync(path.join(directory, "python", "bin", "python3.14"), PYTHON_STUB, { mode: 0o755 });
    fs.symlinkSync("python3.14", path.join(directory, "python", "bin", "python3"));
    addToPythonArchive(directory);
  });
  const contents = { "companion.tar.gz": companion, "python.tar.gz": python, "client.whl": Buffer.from("client"), "dep.whl": Buffer.from("dep") };
  const pins: IIosToolchainPins = {
    companion: pin("companion.tar.gz", companion),
    python: pin("python.tar.gz", python),
    client: pin("client.whl", contents["client.whl"]),
    clientDependencies: [pin("dep.whl", contents["dep.whl"])],
  };
  const served = new Map(Object.entries(contents).map(([name, body]) => [`https://example.com/${name}`, body]));
  const commands: ICommandRequest[] = [];
  const downloads: string[] = [];
  return {
    served: served,
    commands: commands,
    downloads: downloads,
    tools: {
      dataDirectory: dataDirectory,
      pins: pins,
      downloadFile: async (url, filePath) => {
        downloads.push(filePath);
        fs.writeFileSync(filePath, served.get(url)!);
      },
      runCommand: (request) => {
        commands.push(request);
        return runExternalCommand(request);
      },
    },
  };
}

function expectNothingInstalled(tools: IDriverInstallTools): void {
  const paths = getIosToolchainPaths(dataDirectory, tools.pins);
  expect(fs.readdirSync(path.dirname(paths.toolchainDirectory))).toEqual([]);
}

describe.skipIf(!isPosix)("installDriver", () => {
  it("puts both programs in one folder, with the companion beside its resources", async () => {
    const { tools } = createFixture();
    await installDriver(tools);
    const paths = getIosToolchainPaths(dataDirectory, tools.pins);
    expect(fs.readdirSync(paths.driverDirectory).sort()).toEqual(["Resources", "idb", "idb_companion"]);
    expect(fs.lstatSync(paths.companionExecutable).isSymbolicLink()).toBe(false);
    expect(fs.readdirSync(paths.toolchainDirectory).sort()).toEqual(["driver", "python"]);
    expect(fs.readdirSync(path.dirname(paths.toolchainDirectory))).toHaveLength(1);
  });

  it("runs idb from PATH through a folder with spaces, always with Muggle's own companion", async () => {
    const { tools } = createFixture();
    await installDriver(tools);
    const paths = getIosToolchainPaths(dataDirectory, tools.pins);
    const output = execFileSync("idb", ["ui", "text", "two words", "$HOME"], {
      encoding: "utf-8",
      env: { PATH: `${paths.driverDirectory}:/usr/bin:/bin`, IDB_COMPANION: "elsewhere:1", IDB_COMPANION_PATH: "/other/idb_companion" },
    });
    expect(output.split("\n")).toEqual([
      `companion=${fs.realpathSync(paths.driverDirectory)}/idb_companion remote=`,
      "arg=-I",
      "arg=-m",
      "arg=idb.cli.main",
      "arg=ui",
      "arg=text",
      "arg=two words",
      "arg=$HOME",
      "",
    ]);
  });

  it("installs the client from the verified files alone, whatever pip is configured to do", async () => {
    const { tools, commands } = createFixture();
    await installDriver(tools);
    const pip = commands.find(({ args }) => args.includes("pip"))!;
    expect(pip.args).toEqual(expect.arrayContaining(["--isolated", "--no-index", "--no-deps", "--no-cache-dir"]));
    expect(pip.env?.PIP_CONFIG_FILE).toBe(os.devNull);
    expect(pip.args.filter((argument) => argument.endsWith(".whl")).map((file) => path.basename(file))).toEqual(["client.whl", "dep.whl"]);
  });

  it.each(["companion.tar.gz", "python.tar.gz", "client.whl", "dep.whl"])("refuses and deletes %s when its hash differs", async (name) => {
    const { tools, served, commands } = createFixture();
    served.set(`https://example.com/${name}`, Buffer.from("tampered"));
    await expect(installDriver(tools)).rejects.toThrow(`${name} 1.0.0 did not match`);
    expectNothingInstalled(tools);
    expect(commands).toEqual([]);
  });

  it("leaves nothing behind when a download stops, then installs on the next run", async () => {
    const { tools } = createFixture();
    const failingTools: IDriverInstallTools = {
      ...tools,
      downloadFile: async (url, filePath) => {
        if (url.endsWith("dep.whl")) {
          throw new Error("connection lost");
        }
        await tools.downloadFile(url, filePath);
      },
    };
    await expect(installDriver(failingTools)).rejects.toThrow("connection lost");
    expectNothingInstalled(tools);
    await installDriver(tools);
    expect(fs.existsSync(getIosToolchainPaths(dataDirectory, tools.pins).clientExecutable)).toBe(true);
  });

  it.each(["pip", "--help"])("keeps nothing when the %s command fails", async (argument) => {
    const { tools } = createFixture();
    const runCommand: IDriverInstallTools["runCommand"] = async (request) =>
      request.args.includes(argument) ? { exitCode: 1, stdout: "", stderr: "broken client" } : tools.runCommand(request);
    await expect(installDriver({ ...tools, runCommand: runCommand })).rejects.toThrow("broken client");
    expectNothingInstalled(tools);
  });

  it("replaces a damaged install, and clears what a killed run left", async () => {
    const { tools } = createFixture();
    const paths = getIosToolchainPaths(dataDirectory, tools.pins);
    fs.mkdirSync(paths.driverDirectory, { recursive: true });
    fs.writeFileSync(path.join(paths.driverDirectory, "leftover"), "");
    const abandoned = `${paths.toolchainDirectory}.partial-999999999`;
    const inUse = `${paths.toolchainDirectory}.partial-${process.ppid}`;
    fs.mkdirSync(abandoned);
    fs.mkdirSync(inUse);
    await installDriver(tools);
    expect(fs.readdirSync(paths.driverDirectory)).not.toContain("leftover");
    expect(fs.existsSync(abandoned)).toBe(false);
    expect(fs.existsSync(inUse)).toBe(true);
  });

  it("keeps the earlier driver when installing a newer one fails", async () => {
    const { tools, served } = createFixture();
    await installDriver(tools);
    const newer = { ...tools, pins: { ...tools.pins, client: { ...tools.pins.client, version: "2.0.0" } } };
    served.set("https://example.com/client.whl", Buffer.from("tampered"));
    await expect(installDriver(newer)).rejects.toThrow("did not match");
    expect(fs.existsSync(getIosToolchainPaths(dataDirectory, tools.pins).clientExecutable)).toBe(true);
  });

  it.each(["/etc/hosts", "../../../../outside"])("refuses an archive whose link leaves its folder (%s)", async (target) => {
    const { tools } = createFixture((directory) => fs.symlinkSync(target, path.join(directory, "python", "escape")));
    await expect(installDriver(tools)).rejects.toThrow("outside its folder");
    expectNothingInstalled(tools);
  });

  it.each([
    ["-tzf", "../outside\n"],
    ["-tzf", "/etc/passwd\n"],
    ["-tzf", "python/../../outside\n"],
    ["-tvzf", "hrw-r--r--  0 root root 0 Dec 31 2023 python/a link to b\n"],
    ["-tvzf", "crw-r--r--  0 root root 1,2 Dec 31 2023 python/device\n"],
  ])("refuses an unsafe entry before unpacking (%s %j)", async (flag, listing) => {
    const { tools, commands } = createFixture();
    const runCommand: IDriverInstallTools["runCommand"] = async (request) =>
      request.args[0] === flag ? { exitCode: 0, stdout: listing, stderr: "" } : tools.runCommand(request);
    await expect(installDriver({ ...tools, runCommand: runCommand })).rejects.toThrow("unsafe");
    expect(commands.some(({ args }) => args[0] === "-xzf")).toBe(false);
    expectNothingInstalled(tools);
  });
});
