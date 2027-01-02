import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { readSyncState } from "../../session-hub/collector/sync-state-store.js";
import { generateEnvelopeKeyPair, openJson, sealJson } from "../../session-hub/crypto/envelope.js";
import { disableMachine, enableMachine } from "../../session-hub/machine/enrollment.js";
import { ensureMachineSettings, readMachineSettings } from "../../session-hub/machine/machine-settings-store.js";
import { readClaudeCodeSession } from "../../session-hub/neutral-form/claude-code-reader.js";
import { parseJsonl } from "../../session-hub/neutral-form/jsonl.js";
import { sessionHubPathsFor } from "../../session-hub/paths.js";
import { runSessionHubPass } from "../../session-hub/session-hub-pass.js";
import {
  FidelityLevel,
  HandoffFailureCode,
  HandoffStatus,
  HarnessKind,
  SyncIdleReason,
  SyncOutcome,
  type CheckoutInventoryEntry,
  type EnvelopeKeyPair,
  type GitProbe,
  type HandoffRequest,
  type HandoffResult,
  type SessionHubDeps,
  type SessionSegment,
} from "../../session-hub/types.js";
import { createFakeArchive, type FakeArchive } from "./fake-archive.js";
import { readSessionHubFixture, SYNTHETIC_SECRETS } from "./fixtures.js";

const REPOSITORY_URL = "https://github.com/example-org/sample-repo.git";
const CLAUDE_SESSION_ID = "0b6f3c2e-1d4a-4c8e-9f21-7a5b3c9d1e01";

let homeDir: string;
let checkoutDir: string;
let archiveKeys: EnvelopeKeyPair;
let archive: FakeArchive;
let deps: SessionHubDeps;
let claudeSessionFile: string;

const fakeGit: GitProbe = {
  factsOf: (cwd) => (cwd === checkoutDir ? { repositoryUrl: REPOSITORY_URL, branch: "feature/sample", headCommit: "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00" } : { repositoryUrl: null, branch: null, headCommit: null }),
  hasCommit: (cwd, commit) => cwd === checkoutDir && commit === "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00",
};

function writeClaudeFixtureInto(cwd: string, extraText = ""): void {
  const lines = readSessionHubFixture("claude-code-session.jsonl").trim().split("\n").map((line) => {
    const record = JSON.parse(line);
    if ("cwd" in record) record.cwd = cwd;
    return JSON.stringify(record);
  });
  if (extraText !== "") {
    lines.push(JSON.stringify({ type: "user", uuid: "u-extra", parentUuid: "u-a4", sessionId: CLAUDE_SESSION_ID, cwd: cwd, isSidechain: false, message: { role: "user", content: extraText } }));
  }
  writeFileSync(claudeSessionFile, `${lines.join("\n")}\n`);
}

function openedSegments(): SessionSegment[] {
  return archive.segments.map((upload) => openJson<SessionSegment>(upload.sealedSegment, archiveKeys.privateKey));
}

async function enable(): Promise<string> {
  const { settings } = await enableMachine(deps.paths.settingsFile, archive, Date.UTC(2027, 0, 1));
  return settings.machineId;
}

function queueHandoff(machineId: string, request: HandoffRequest, sealedTo?: string): string {
  const handoffId = `handoff-${archive.handoffs.length + 1}`;
  const machinePublicKey = sealedTo ?? readMachineSettings(deps.paths.settingsFile)!.machineKeyPair.publicKey;
  archive.handoffs.push({ handoffId: handoffId, destinationMachineId: machineId, status: HandoffStatus.Waiting, sealedRequest: sealJson(request, machinePublicKey), sealedResult: null });
  return handoffId;
}

function handoffResultOf(handoffId: string): HandoffResult {
  return openJson<HandoffResult>(archive.handoffs.find((handoff) => handoff.handoffId === handoffId)!.sealedResult!, archiveKeys.privateKey);
}

function requestFor(level: FidelityLevel, destinationHarness: HarnessKind): HandoffRequest {
  const lines = readSessionHubFixture("claude-code-session.jsonl");
  const session = readClaudeCodeSession(parseJsonl(lines), "fallback");
  return {
    sourceArchiveSessionId: "archive-source-1",
    destinationHarness: destinationHarness,
    level: level,
    header: { ...session.header, project: { cwd: "/elsewhere/sample-repo", repositoryUrl: "git@github.com:example-org/sample-repo.git", branch: "feature/sample", lastCommit: "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00" } },
    turns: session.turns,
    nativeLines: lines.trim().split("\n"),
  };
}

beforeEach(() => {
  homeDir = mkdtempSync(join(tmpdir(), "session-hub-home-"));
  checkoutDir = join(homeDir, "checkouts", "sample-repo");
  mkdirSync(checkoutDir, { recursive: true });
  const paths = sessionHubPathsFor({ env: {}, homeDir: homeDir, muggleDataDir: join(homeDir, ".muggle-ai") });
  const projectDir = join(paths.claudeProjectsDir, "sample-project");
  mkdirSync(projectDir, { recursive: true });
  claudeSessionFile = join(projectDir, `${CLAUDE_SESSION_ID}.jsonl`);
  writeClaudeFixtureInto(checkoutDir);
  const codexDayDir = join(paths.codexSessionsDir, "2027", "01", "01");
  mkdirSync(codexDayDir, { recursive: true });
  writeFileSync(join(codexDayDir, "rollout-2027-01-01T11-00-00-019b7a10-0000-7000-8000-00000000a001.jsonl"), readSessionHubFixture("codex-rollout.jsonl"));
  archiveKeys = generateEnvelopeKeyPair();
  archive = createFakeArchive(archiveKeys.publicKey);
  let clockMs = Date.UTC(2027, 0, 1, 12);
  deps = { paths: paths, archive: archive, git: fakeGit, nowMs: () => (clockMs += 1000) };
});

describe("opt-in", () => {
  it("reads nothing and calls nothing before the machine is enabled", async () => {
    const report = await runSessionHubPass(deps);

    expect(report.idleReason).toBe(SyncIdleReason.SyncOff);
    expect(archive.callCount).toBe(0);
    expect(existsSync(deps.paths.syncStateFile)).toBe(false);
  });

  it("creates settings with sync off and a machine key pair", () => {
    const settings = ensureMachineSettings(deps.paths.settingsFile);

    expect(settings.isSyncEnabled).toBe(false);
    expect(settings.archivePublicKey).toBeNull();
    expect(settings.machineKeyPair.publicKey).toHaveLength(44);
  });

  it("refuses to enable before the phone has made the archive key", async () => {
    archive.archivePublicKey = null;

    await expect(enableMachine(deps.paths.settingsFile, archive, 0)).rejects.toThrow("No archive key yet");
    expect(readMachineSettings(deps.paths.settingsFile)!.isSyncEnabled).toBe(false);
  });

  it("stops sending once disabled", async () => {
    await enable();
    disableMachine(deps.paths.settingsFile);
    const callsBefore = archive.callCount;

    expect((await runSessionHubPass(deps)).idleReason).toBe(SyncIdleReason.SyncOff);
    expect(archive.callCount).toBe(callsBefore);
  });

  it("sends nothing while the phone has the machine paused", async () => {
    const machineId = await enable();
    archive.machines.get(machineId)!.isSyncPaused = true;

    expect((await runSessionHubPass(deps)).idleReason).toBe(SyncIdleReason.PausedFromPhone);
    expect(archive.segments).toHaveLength(0);
  });

  it("turns sync off here when the phone removed the machine", async () => {
    const machineId = await enable();
    archive.machines.delete(machineId);

    expect((await runSessionHubPass(deps)).idleReason).toBe(SyncIdleReason.MachineRemoved);
    expect(readMachineSettings(deps.paths.settingsFile)!.isSyncEnabled).toBe(false);
  });
});

describe("collection", () => {
  it("seals each session to the archive key and uploads it with only routing metadata in the clear", async () => {
    const machineId = await enable();

    const report = await runSessionHubPass(deps);

    expect(report.outcomes[SyncOutcome.Replaced]).toBe(2);
    expect(archive.segments.map((upload) => [upload.machineId, upload.harness, upload.revision, upload.segmentIndex]).sort()).toEqual([
      [machineId, HarnessKind.ClaudeCode, 1, 0],
      [machineId, HarnessKind.Codex, 1, 0],
    ]);
    expect(archive.segments.every((upload) => !upload.sealedSegment.includes("HERON"))).toBe(true);
    const titles = openedSegments().map((segment) => segment.header.title).sort();
    expect(titles).toEqual(["Remember the code word HERON-19 and the number 3. Reply OK.", "Remember the code word PELICAN-42 and the number 7. Reply OK."]);
  });

  it("fills the project reference from the checkout and reports the sealed checkout inventory", async () => {
    const machineId = await enable();

    await runSessionHubPass(deps);

    const claudeSegment = openedSegments().find((segment) => segment.header.harness === HarnessKind.ClaudeCode)!;
    expect(claudeSegment.header.project).toEqual({ cwd: checkoutDir, repositoryUrl: REPOSITORY_URL, branch: "feature/sample", lastCommit: "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00" });
    const inventory = openJson<CheckoutInventoryEntry[]>(archive.machines.get(machineId)!.sealedInventory!, archiveKeys.privateKey);
    expect(inventory).toContainEqual({ repositoryUrl: REPOSITORY_URL, cwd: checkoutDir });
  });

  it("skips unchanged files and sends only what a live session appended, with a masked secret", async () => {
    await enable();
    await runSessionHubPass(deps);
    const firstUploadCount = archive.segments.length;

    expect((await runSessionHubPass(deps)).outcomes[SyncOutcome.Unchanged]).toBe(2);
    expect(archive.segments).toHaveLength(firstUploadCount);

    writeClaudeFixtureInto(checkoutDir, `Now use ${SYNTHETIC_SECRETS.githubToken}`);
    const appended = await runSessionHubPass(deps);

    expect(appended.outcomes[SyncOutcome.Appended]).toBe(1);
    const appendedUpload = archive.segments[archive.segments.length - 1]!;
    expect(appendedUpload.segmentIndex).toBe(1);
    const appendedSegment = openJson<SessionSegment>(appendedUpload.sealedSegment, archiveKeys.privateKey);
    expect(appendedSegment.firstTurnIndex).toBe(6);
    expect(appendedSegment.turns.map((turn) => turn.text)).toEqual(["Now use [masked:github-token]"]);
    expect(JSON.stringify(appendedSegment)).not.toContain(SYNTHETIC_SECRETS.githubToken);
  });

  it("keeps a failed upload's record so the next pass sends it again", async () => {
    await enable();
    const uploadSegment = archive.uploadSegment;
    archive.uploadSegment = async () => {
      throw new Error("offline");
    };

    expect((await runSessionHubPass(deps)).outcomes[SyncOutcome.Failed]).toBe(2);
    archive.uploadSegment = uploadSegment;
    expect((await runSessionHubPass(deps)).outcomes[SyncOutcome.Replaced]).toBe(2);
  });
});

describe("handoffs", () => {
  it("rebuilds a Claude Code session as a Codex rollout in the checkout and reports its resume command", async () => {
    const machineId = await enable();
    await runSessionHubPass(deps);
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Rebuilt, HarnessKind.Codex));

    const report = await runSessionHubPass(deps);
    const handoffResult = handoffResultOf(handoffId);

    expect(report.handoffs).toEqual([{ handoffId: handoffId, status: HandoffStatus.Started, message: expect.stringContaining("codex resume") }]);
    expect(handoffResult.prepared!.command).toBe(`codex resume ${handoffResult.prepared!.nativeSessionId}`);
    expect(handoffResult.prepared!.sessionPath.startsWith(deps.paths.codexSessionsDir)).toBe(true);
    expect(handoffResult.checkout).toEqual({ cwd: checkoutDir, isOnBranch: true, hasCommit: true });
    const rolloutMeta = JSON.parse(readFileSync(handoffResult.prepared!.sessionPath, "utf8").split("\n")[0]!);
    expect(rolloutMeta.payload.cwd).toBe(checkoutDir);
  });

  it("links the prepared session back to its source when it is collected", async () => {
    const machineId = await enable();
    await runSessionHubPass(deps);
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Rebuilt, HarnessKind.Codex));
    await runSessionHubPass(deps);
    const newSessionId = handoffResultOf(handoffId).prepared!.nativeSessionId!;

    await runSessionHubPass(deps);

    const preparedSegment = openedSegments().find((segment) => segment.header.nativeSessionId === newSessionId)!;
    expect(preparedSegment.header.parentArchiveSessionId).toBe("archive-source-1");
  });

  it("continues a Claude Code session in full under a new id", async () => {
    const machineId = await enable();
    await runSessionHubPass(deps);
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Full, HarnessKind.ClaudeCode));

    await runSessionHubPass(deps);
    const prepared = handoffResultOf(handoffId).prepared!;

    expect(prepared.command).toBe(`claude --resume ${prepared.nativeSessionId}`);
    expect(readFileSync(prepared.sessionPath, "utf8").trim().split("\n")).toHaveLength(15);
  });

  it("writes a brief and transcript for Briefed and returns the start command", async () => {
    const machineId = await enable();
    await runSessionHubPass(deps);
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Briefed, HarnessKind.Codex));

    await runSessionHubPass(deps);
    const prepared = handoffResultOf(handoffId).prepared!;

    expect(prepared.nativeSessionId).toBeNull();
    expect(prepared.command).toContain(`Read the brief at ${prepared.sessionPath}`);
    expect(readFileSync(prepared.sessionPath, "utf8")).toContain("## Last request");
    expect(readSyncState(deps.paths.syncStateFile).parentArchiveSessionIdByBriefPath[prepared.sessionPath]).toBe("archive-source-1");
  });

  it("fails with NO_CHECKOUT when this machine has no checkout of the repository", async () => {
    const machineId = await enable();
    const request = requestFor(FidelityLevel.Rebuilt, HarnessKind.Codex);
    request.header.project.repositoryUrl = "https://github.com/example-org/other-repo";
    const handoffId = queueHandoff(machineId, request);

    await runSessionHubPass(deps);

    expect(handoffResultOf(handoffId)).toMatchObject({ status: HandoffStatus.Failed, failureCode: HandoffFailureCode.NoCheckout });
  });

  it("fails with UNREADABLE_REQUEST for a handoff sealed to another machine", async () => {
    const machineId = await enable();
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Rebuilt, HarnessKind.Codex), generateEnvelopeKeyPair().publicKey);

    await runSessionHubPass(deps);

    expect(handoffResultOf(handoffId)).toMatchObject({ status: HandoffStatus.Failed, failureCode: HandoffFailureCode.UnreadableRequest });
  });

  it("fails with UNSUPPORTED_LEVEL for Full across harnesses", async () => {
    const machineId = await enable();
    await runSessionHubPass(deps);
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Full, HarnessKind.Codex));

    await runSessionHubPass(deps);

    expect(handoffResultOf(handoffId)).toMatchObject({ status: HandoffStatus.Failed, failureCode: HandoffFailureCode.UnsupportedLevel });
  });

  it("leaves a handoff another pass already claimed", async () => {
    const machineId = await enable();
    const handoffId = queueHandoff(machineId, requestFor(FidelityLevel.Rebuilt, HarnessKind.Codex));
    archive.claimHandoff = async () => false;

    const report = await runSessionHubPass(deps);

    expect(report.handoffs).toEqual([]);
    expect(archive.handoffs.find((handoff) => handoff.handoffId === handoffId)!.sealedResult).toBeNull();
  });
});
