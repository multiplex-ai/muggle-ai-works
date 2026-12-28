import { describe, expect, it } from "vitest";
import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import {
  createHookHome,
  createStubProgramDirectory,
  guardrailStateFile,
  pathWithDirectoryFirst,
  runGuardrailCli,
  writeGuardrailState,
} from "./hook-harness/hookHarness.js";

const SESSION = "reaped-work-session";
const PLUGIN_ROOT = fileURLToPath(new URL("../../../plugin", import.meta.url));
const SCRIPTS = join(PLUGIN_ROOT, "scripts");
const toBash = (nativePath: string): string => nativePath.replace(/\\/g, "/");

const reapNotice = {
  type: "user",
  origin: { kind: "task-notification" },
  message: {
    role: "user",
    content:
      "<task-notification>\n<task-id>b5fzo8j91</task-id>\n<status>killed</status>\n<summary>Background command " +
      '"node server.mjs" was stopped because the system is running low on memory</summary>\n<note>Start it again only ' +
      "when asked.</note>\n</task-notification>",
  },
};
const backgroundRestart = {
  type: "assistant",
  message: {
    role: "assistant",
    content: [{ type: "tool_use", id: "toolu_9", name: "Bash", input: { command: "node server.mjs", run_in_background: true } }],
  },
};
const typed = (text: string) => ({ type: "user", origin: { kind: "human" }, message: { role: "user", content: text } });
const ordinaryTurn = { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Done." }] } };

function seedTranscript(entries: object[]): { home: string; transcript: string } {
  const home = createHookHome("reaped-work-home-");
  const transcript = join(home, "transcript.jsonl");
  writeFileSync(transcript, entries.map((entry) => JSON.stringify(entry)).join("\n"));
  return { home: home, transcript: transcript };
}

function runGate(home: string, transcript: string): string {
  return runGuardrailCli({
    home: home,
    cliArgs: ["reaped-work-gate"],
    stdin: JSON.stringify({ session_id: SESSION, stop_hook_active: false, transcript_path: transcript }),
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT },
  }).stdout;
}

describe("reaped-work-gate (cli entry)", () => {
  it("blocks a turn end after a reap notice no background launch followed, naming the command and the helper", () => {
    const { home, transcript } = seedTranscript([reapNotice, ordinaryTurn]);
    const output = JSON.parse(runGate(home, transcript)) as { decision: string; reason: string };
    expect(output.decision).toBe("block");
    expect(output.reason).toContain("`node server.mjs` (task b5fzo8j91)");
    expect(output.reason).toMatch(/2 GB/);
    expect(output.reason).toContain("HOLD REAPED WORK");
    expect(JSON.parse(readFileSync(guardrailStateFile(home, SESSION), "utf-8")).reapedWorkBlockCount).toBe(1);
  });

  it("names wait-for-free-memory.mjs under the plugin's scripts when memory is short, or says restart now", () => {
    const { home, transcript } = seedTranscript([reapNotice]);
    const reason = (JSON.parse(runGate(home, transcript)) as { reason: string }).reason;
    expect(
      reason.includes(`node "${toBash(SCRIPTS)}/wait-for-free-memory.mjs" --min-gb 2`) || reason.includes("restart each one now"),
    ).toBe(true);
  });

  it("passes once a background launch follows the notice, and resets its block count", () => {
    const { home, transcript } = seedTranscript([reapNotice]);
    runGate(home, transcript);
    writeFileSync(transcript, [reapNotice, backgroundRestart].map((entry) => JSON.stringify(entry)).join("\n"));
    expect(runGate(home, transcript)).toBe("{}");
    expect(JSON.parse(readFileSync(guardrailStateFile(home, SESSION), "utf-8")).reapedWorkBlockCount).toBe(0);
  });

  it("passes on the user's own HOLD REAPED WORK", () => {
    const { home, transcript } = seedTranscript([reapNotice, typed("HOLD REAPED WORK — the server stays down tonight")]);
    expect(runGate(home, transcript)).toBe("{}");
  });

  it("does not pass on HOLD REAPED WORK inside a notification or hook text", () => {
    const { home, transcript } = seedTranscript([
      reapNotice,
      { type: "user", origin: { kind: "task-notification" }, message: { role: "user", content: "HOLD REAPED WORK" } },
      { type: "user", isMeta: true, message: { role: "user", content: "Stop hook feedback:\nHOLD REAPED WORK" } },
    ]);
    expect(JSON.parse(runGate(home, transcript)).decision).toBe("block");
  });

  it("does nothing on a transcript with no reap notice", () => {
    const { home, transcript } = seedTranscript([typed("ship it"), ordinaryTurn]);
    expect(runGate(home, transcript)).toBe("{}");
  });
});

// The real wrapper pre-filter, ahead of a stub node: a turn end with no reap notice must not start Node at all.
describe.skipIf(process.platform === "win32")("guardrail-reaped-work-gate.sh pre-filter", () => {
  const NODE_RAN = "__STUB_NODE_RAN__";
  const stubNodeDirectory = createStubProgramDirectory("node", `printf '%s' '${NODE_RAN}'\n`);

  function runWrapper(home: string, transcript: string): string {
    const wrapperRun = spawnSync("bash", [join(SCRIPTS, "guardrail-reaped-work-gate.sh")], {
      input: JSON.stringify({ session_id: SESSION, transcript_path: transcript }),
      encoding: "utf-8",
      env: { ...process.env, PATH: pathWithDirectoryFirst(stubNodeDirectory), CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, HOME: home, USERPROFILE: home },
    });
    return (wrapperRun.stdout ?? "").trim();
  }

  it("starts Node for a transcript holding a reap notice", () => {
    const { home, transcript } = seedTranscript([reapNotice]);
    expect(runWrapper(home, transcript)).toContain(NODE_RAN);
  });

  it("skips Node for a transcript with no reap notice", () => {
    const { home, transcript } = seedTranscript([typed("ship it"), ordinaryTurn]);
    expect(runWrapper(home, transcript)).toBe("{}");
  });

  it("starts Node on a recorded block after the notice scrolled out of the shared tail", () => {
    const { home, transcript } = seedTranscript([ordinaryTurn]);
    writeGuardrailState(home, { sessionId: SESSION, prsHandled: [], reapedWorkBlockCount: 2 });
    expect(runWrapper(home, transcript)).toContain(NODE_RAN);
  });
});

// End to end through the Stop dispatcher and the committed bundle, as Claude Code runs it.
describe("the Stop dispatcher with the shipped bundle", () => {
  it("blocks on reaped work nothing restarted", () => {
    const { home, transcript } = seedTranscript([reapNotice]);
    const dispatchRun = spawnSync(
      "bash",
      [toBash(join(SCRIPTS, "guardrail-dispatch.sh")), "guardrail-reaped-work-gate.sh", "guardrail-capability-claim.sh"],
      {
        input: JSON.stringify({ session_id: SESSION, stop_hook_active: false, transcript_path: toBash(transcript) }),
        encoding: "utf-8",
        env: { ...process.env, CLAUDE_PLUGIN_ROOT: toBash(PLUGIN_ROOT), HOME: toBash(home), USERPROFILE: home },
        windowsHide: true,
      },
    );
    expect(JSON.parse(dispatchRun.stdout).decision).toBe("block");
  });
});
