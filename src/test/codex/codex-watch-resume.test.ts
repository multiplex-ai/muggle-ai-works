import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { listCodexSessions } from "../../watch/codex-sessions.js";
import { executeWatcherRecoveries } from "../../watch/recovery.js";
import { ClaudeTurnStatus, ServiceLoopReportKind, WatcherRecoveryOutcome, WorkSessionAgent } from "../../watch/types.js";
import { CODEX_BIN, CodexSession, codexCommand, runToCompletion } from "./support/codexSession.js";
import { assistantMessage, messageTexts, MockResponsesServer } from "./support/mockResponsesServer.js";

it.skipIf(!CODEX_BIN)("resumes the idle Codex PR owner with its earlier turn in context", async () => {
  const model = new MockResponsesServer();
  const session = new CodexSession(model);
  const sessions = join(session.codexHome, "sessions");
  const run = async (args: string[]) => {
    const { program, argv } = codexCommand(args);
    const result = await runToCompletion(program, argv, { cwd: session.workspace, env: session.env() });
    expect(result.status, result.stderr).toBe(0);
    return result;
  };
  try {
    await model.start();
    // The watch needs a persisted rollout, not a plugin installation or a real account.
    session.prepare(() => writeFileSync(join(session.codexHome, "config.toml"), ""));
    execFileSync("git", ["init", "--quiet"], { cwd: session.workspace });
    model.useScript(() => assistantMessage("Waiting for review."));
    await run(["exec", "--json", "Remember the blue review folder."]);
    const owners = listCodexSessions(sessions, Date.now());
    expect(owners).toHaveLength(1);
    const [owner] = owners;
    expect(owner.turnStatus).toBe(ClaudeTurnStatus.Idle);

    const launches: string[][] = [];
    const unexpected = (): never => { throw new Error("Codex recovery called a Claude-only operation"); };
    const result = executeWatcherRecoveries([{
      ownerSessionId: owner.sessionId,
      ownerAgent: WorkSessionAgent.Codex,
      slotSlug: "review-folder",
      slotDir: session.home,
      prNumber: 7,
      reportKind: ServiceLoopReportKind.Event,
      outcome: WatcherRecoveryOutcome.ResumeDue,
    }], {}, {
      // Exercise the exact production argv with the test runner's CLI, including npm shims.
      platform: "linux",
      runCommand: (command, args, options) => {
        expect(command).toBe("codex");
        expect(options?.cwd).toBe(owner.cwd);
        expect(options?.detached).toBe(true);
        launches.push([...args]);
        return { exitCode: 0, stdout: "" };
      },
      nowMs: Date.now(),
      codexOwners: new Map([[owner.sessionId, owner]]),
      claudeProjectsDir: join(session.home, "absent"),
      canRestartIn: unexpected,
      waitForExit: unexpected,
      isSessionRunning: unexpected,
      pinSessionName: unexpected,
    });
    expect(result.recoveries[0].outcome).toBe(WatcherRecoveryOutcome.WakeStarted);
    expect(launches).toHaveLength(1);
    model.useScript(() => assistantMessage("Review received."));
    await run(launches[0]);
    const messages = messageTexts(model.requests[0], "user").join("\n");
    expect(messages).toContain("Remember the blue review folder.");
    expect(messages).toContain("$muggle:muggle-pr-followup review-folder 7 --wake=event");
    expect(listCodexSessions(sessions, Date.now()).map((record) => record.sessionId)).toEqual([owner.sessionId]);
  } finally {
    await model.stop();
    for (const dir of [session.workspace, session.codexHome, session.home, session.fakeBin]) {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}, 180_000);
