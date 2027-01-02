import { describe, expect, it } from "vitest";

import { executeIosSetupCommand } from "../../../cli/ios-setup/ios-setup-command.js";
import { XCODE_ARCHIVE_PATTERN } from "../../../cli/ios-setup/ios-setup-constants.js";
import type { IDownloadEntry } from "../../../cli/ios-setup/ios-setup-types.js";
import { listXcodeDownloads } from "../../../cli/ios-setup/xcode-install.js";
import {
  createCapturedIo,
  createFakeSetup,
  FAKE_XCODE,
  NO_DEVICES,
  NO_RUNTIMES,
  STAGING_DIRECTORY,
  type IFakeSetup,
  type IFakeSetupState,
} from "./support/fake-ios-setup.js";

const ARCHIVE = "Xcode_26.3_Apple_silicon.xip";
const AFTER_XCODE = ["licence", "runtime", "driver", "studio", "template", "proof"];

const file = (name: string, sizeBytes = 100): IDownloadEntry => ({ name: name, sizeBytes: sizeBytes });

/** A Mac with no Xcode, whose next one has accepted nothing yet. */
function createBareSetup(overrides: Partial<IFakeSetupState> = {}): IFakeSetup {
  const machine = { isLicenceAccepted: false, isFirstLaunchDone: false, simctlOutput: NO_RUNTIMES, devicesOutput: NO_DEVICES };
  return createFakeSetup({ ...overrides, machine: { ...machine, ...overrides.machine } });
}

async function run(setup: IFakeSetup, answer = true): Promise<{ exitCode: number; text: string; questions: string[] }> {
  const io = createCapturedIo(setup, answer);
  const exitCode = await executeIosSetupCommand({}, io);
  return { exitCode: exitCode, text: io.lines.join("\n"), questions: io.questions };
}

const moveOf = (setup: IFakeSetup): readonly string[] | undefined => setup.installCommands.find(({ command }) => command === "/bin/mv")?.args;

describe("installing Xcode", () => {
  it("does nothing before the user approves", async () => {
    const setup = createBareSetup();
    const { questions } = await run(setup, false);
    expect(questions).toHaveLength(1);
    expect(setup.changes).toEqual([]);
  });

  it("opens Apple's page, waits for the whole download, installs it and goes on to the end", async () => {
    const setup = createBareSetup({
      downloads: [[], [file(ARCHIVE, 0), file(`${ARCHIVE}.part`, 10)], [file(ARCHIVE, 50)], [file(ARCHIVE, 100)], [file(ARCHIVE, 100)]],
    });
    const { exitCode, questions } = await run(setup);
    expect(exitCode).toBe(0);
    expect(questions).toHaveLength(1);
    expect(setup.changes).toEqual(["page", "xcode", `removed ${STAGING_DIRECTORY}`, ...AFTER_XCODE]);
    expect(setup.installCommands[0].args).toEqual(["https://developer.apple.com/download/all/?q=Xcode%2026.3"]);
    expect(moveOf(setup)).toEqual(["-n", `${STAGING_DIRECTORY}/Xcode.app`, "/Applications/Xcode.app"]);
    expect(setup.state.downloads).toHaveLength(1);
  });

  it("uses a download that is already there without opening the page", async () => {
    const setup = createBareSetup({ downloads: [[file(ARCHIVE)]] });
    expect((await run(setup)).exitCode).toBe(0);
    expect(setup.changes).not.toContain("page");
  });

  it("keeps an older Xcode beside the new one", async () => {
    const setup = createBareSetup({
      machine: { xcodes: [{ appPath: "/Applications/Xcode.app", version: "16.4" }] },
      downloads: [[file(ARCHIVE)]],
    });
    expect((await run(setup)).exitCode).toBe(0);
    expect(moveOf(setup)?.[2]).toBe("/Applications/Xcode_26.3.app");
  });

  it("uses the user's own Applications folder when the shared one is closed to them", async () => {
    const setup = createBareSetup({ downloads: [[file(ARCHIVE)]], canWriteApplications: false });
    expect((await run(setup)).exitCode).toBe(0);
    expect(moveOf(setup)?.[2]).toBe("/Users/dev/Applications/Xcode.app");
  });

  it.each([
    [{ isSignedByApple: false }, "not signed by Apple"],
    [{ downloadedXcode: { version: "26.3", minimumMacOs: "26.6" } }, "cannot be used here"],
  ])("installs nothing and cleans up when the download is wrong: %j", async (overrides, text) => {
    const setup = createBareSetup({ downloads: [[file(ARCHIVE)]], ...overrides });
    const result = await run(setup);
    expect(result.exitCode).toBe(1);
    expect(result.text).toContain(text);
    expect(setup.changes).toEqual([`removed ${STAGING_DIRECTORY}`]);
  });

  it("says how to go on when the Downloads folder cannot be read, and stops waiting in the end", async () => {
    const setup = createBareSetup({ downloads: [undefined] });
    const result = await run(setup);
    expect(result.exitCode).toBe(1);
    expect(result.text).toContain("No Xcode download arrived");
    expect(setup.notices.join("\n")).toContain("move Xcode into Applications");
    expect(setup.changes).toEqual(["page"]);
  });
});

describe("accepting the licence", () => {
  it("asks macOS for the password, with any Xcode path", async () => {
    const setup = createBareSetup({ machine: { xcodes: [{ appPath: "/Applications/Xcode Dev's.app", version: "26.3" }] } });
    expect((await run(setup)).exitCode).toBe(0);
    const request = setup.installCommands.find(({ command }) => command === "/usr/bin/osascript");
    const developer = `'/Applications/Xcode Dev'\\''s.app/Contents/Developer`;
    const xcodebuild = `/usr/bin/env DEVELOPER_DIR=${developer}' ${developer}/usr/bin/xcodebuild'`;
    expect(request?.args).toContain(`${xcodebuild} -license accept && ${xcodebuild} -runFirstLaunch`);
  });

  it("gives the command to run by hand when the password is refused", async () => {
    const setup = createBareSetup({ machine: { xcodes: [FAKE_XCODE] }, isPasswordGiven: false });
    const result = await run(setup);
    expect(result.exitCode).toBe(1);
    expect(result.text).toContain("sudo /usr/bin/env DEVELOPER_DIR=");
    expect(setup.changes).toEqual([]);
  });

  it("gives no administrator rights to an Xcode that Apple did not sign", async () => {
    const setup = createBareSetup({ machine: { xcodes: [FAKE_XCODE] }, isSignedByApple: false });
    expect((await run(setup)).exitCode).toBe(1);
    expect(setup.installCommands.some(({ command }) => command === "/usr/bin/osascript")).toBe(false);
  });
});

describe("finding the download", () => {
  it.each([
    ["Xcode_26.3.xip", "26.3"],
    ["Xcode_26.3_Universal.xip", "26.3"],
    ["Xcode_26.3_Apple_silicon (1).xip", "26.3"],
    ["Xcode_26.3_Apple_silicon-2.xip", "26.3"],
    ["Xcode_26.4_beta_Apple_silicon.xip", undefined],
    ["Xcode_26.3_Apple_silicon.xip.download", undefined],
    ["Command_Line_Tools_for_Xcode_26.3.dmg", undefined],
  ])("reads the version of %s as %s", (name, version) => {
    expect(XCODE_ARCHIVE_PATTERN.exec(name)?.[1]).toBe(version);
  });

  it("takes the newest this macOS can run, and an app Safari unpacked before any archive", () => {
    const entries = ["Xcode_16.4.xip", "Xcode_26.2_Universal.xip", ARCHIVE, "Xcode_26.4.xip"].map((name) => file(name));
    expect(listXcodeDownloads(entries, "15.6").map(({ name }) => name)).toEqual([ARCHIVE, "Xcode_26.2_Universal.xip"]);
    expect(listXcodeDownloads(entries, "26.2")[0].name).toBe("Xcode_26.4.xip");
    expect(listXcodeDownloads([...entries, file("Xcode.app")], "15.6")[0].name).toBe("Xcode.app");
  });
});
