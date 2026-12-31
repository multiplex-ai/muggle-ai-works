import { describe, expect, it } from "vitest";
import { spawnSync } from "child_process";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import {
  createHookHome,
  createStubProgramDirectory,
  guardrailStateFile,
  pathWithDirectoryFirst,
  runGuardrailCli,
} from "./hook-harness/hookHarness.js";

const SESSION = "build-after-design-session";
const PR_URL = "https://github.com/acme/brain/pull/722";
const PLUGIN_ROOT = fileURLToPath(new URL("../../../plugin", import.meta.url));
const SCRIPTS = join(PLUGIN_ROOT, "scripts");
const toBash = (nativePath: string): string => nativePath.replace(/\\/g, "/");
const typed = (text: string) => ({ type: "user", origin: { kind: "human" }, message: { role: "user", content: text } });

function designLedger(startedAt: string | null): object[] {
  return [
    {
      pr: `acme/brain#722 ${PR_URL}`,
      state: "merged",
      title: "Local-mode charging design",
      designSpec: true,
      designBuilds: [{ spec: "docs/designs/local-mode-charging.md", buildSlug: "local-mode-charging", startedAt: startedAt, decision: null }],
    },
  ];
}

function seedHome(
  ledger: object[],
  transcriptLines: object[] = [],
  autoBuildAfterDesign?: string,
): { home: string; transcript: string } {
  const home = createHookHome("build-after-design-home-");
  const chatsDir = join(home, ".muggle-ai", "muggle-do", "chats");
  mkdirSync(chatsDir, { recursive: true });
  writeFileSync(join(chatsDir, `${SESSION}.json`), JSON.stringify(ledger, null, 2));
  if (autoBuildAfterDesign) {
    writeFileSync(
      join(home, ".muggle-ai", "preferences.json"),
      JSON.stringify({ version: 1, preferences: { autoBuildAfterDesign: autoBuildAfterDesign } }),
    );
  }
  const transcript = join(home, "transcript.jsonl");
  writeFileSync(transcript, transcriptLines.map((line) => JSON.stringify(line)).join("\n"));
  return { home: home, transcript: transcript };
}

function runGate(home: string, transcript: string): string {
  return runGuardrailCli({
    home: home,
    cliArgs: ["build-after-design-gate"],
    stdin: JSON.stringify({ session_id: SESSION, stop_hook_active: false, transcript_path: transcript }),
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT },
  }).stdout;
}

describe("build-after-design-gate (cli entry)", () => {
  it("blocks a turn end on a merged design whose build never started, naming the PR and the dispatch", () => {
    const { home, transcript } = seedHome(designLedger(null));
    const output = JSON.parse(runGate(home, transcript)) as { decision: string; reason: string };
    expect(output.decision).toBe("block");
    expect(output.reason).toContain(`PR #722 (${PR_URL})`);
    expect(output.reason).toContain(
      `/muggle-do build design ${PR_URL} spec=docs/designs/local-mode-charging.md slug=local-mode-charging`,
    );
    expect(output.reason).toContain("HOLD BUILD #<pr-number>");
  });

  it("shortens the instruction on a repeat block", () => {
    const { home, transcript } = seedHome(designLedger(null));
    runGate(home, transcript);
    expect(JSON.parse(runGate(home, transcript)).reason).toMatch(/^Design build still not started \(reminder 2\)/);
  });

  it("passes once the build is recorded started", () => {
    const { home, transcript } = seedHome(designLedger("2026-12-30T10:00:00Z"));
    expect(runGate(home, transcript)).toBe("{}");
  });

  it.each(["ask", "never"])("passes when autoBuildAfterDesign is %s", (preferenceValue) => {
    const { home, transcript } = seedHome(designLedger(null), [], preferenceValue);
    expect(runGate(home, transcript)).toBe("{}");
  });

  it("releases on the user's own HOLD BUILD and keeps it for the session", () => {
    const { home, transcript } = seedHome(designLedger(null), [typed("HOLD BUILD #722 — pricing review first")]);
    expect(runGate(home, transcript)).toBe("{}");
    expect(JSON.parse(readFileSync(guardrailStateFile(home, SESSION), "utf-8")).buildHeldPrNumbers).toEqual([722]);
    writeFileSync(transcript, "");
    expect(runGate(home, transcript)).toBe("{}");
  });

  it("does not release on a hold the agent wrote or another PR's hold", () => {
    const { home, transcript } = seedHome(designLedger(null), [
      { type: "assistant", message: { role: "assistant", content: "HOLD BUILD #722" } },
      typed("HOLD BUILD #828"),
    ]);
    expect(JSON.parse(runGate(home, transcript)).decision).toBe("block");
  });
});

// The real wrapper pre-filter, ahead of a stub node: a session with no design record owed must not start Node.
describe.skipIf(process.platform === "win32")("guardrail-build-after-design-gate.sh pre-filter", () => {
  const NODE_RAN = "__STUB_NODE_RAN__";
  const stubNodeDirectory = createStubProgramDirectory("node", `printf '%s' '${NODE_RAN}'\n`);

  function runWrapper(home: string): string {
    const wrapperRun = spawnSync("bash", [join(SCRIPTS, "guardrail-build-after-design-gate.sh")], {
      input: JSON.stringify({ session_id: SESSION }),
      encoding: "utf-8",
      env: { ...process.env, PATH: pathWithDirectoryFirst(stubNodeDirectory), CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, HOME: home, USERPROFILE: home },
    });
    return (wrapperRun.stdout ?? "").trim();
  }

  it("starts Node for a design record with a build not started", () => {
    expect(runWrapper(seedHome(designLedger(null)).home)).toContain(NODE_RAN);
  });

  it.each([
    ["no ledger", () => createHookHome("build-after-design-empty-")],
    ["a ledger with no design record", () => seedHome([{ pr: PR_URL, state: "merged", title: "Fix login" }]).home],
    ["a design whose build started", () => seedHome(designLedger("2026-12-30T10:00:00Z")).home],
  ])("skips Node for %s", (_label, makeHome) => {
    expect(runWrapper(makeHome())).toBe("{}");
  });
});

// End to end through the Stop dispatcher and the committed bundle, as Claude Code runs it.
describe("the Stop dispatcher with the shipped bundle", () => {
  it("blocks on a merged design whose build never started", () => {
    const { home, transcript } = seedHome(designLedger(null));
    const dispatchRun = spawnSync(
      "bash",
      [toBash(join(SCRIPTS, "guardrail-dispatch.sh")), "guardrail-build-after-design-gate.sh"],
      {
        input: JSON.stringify({ session_id: SESSION, stop_hook_active: false, transcript_path: transcript }),
        encoding: "utf-8",
        env: { ...process.env, CLAUDE_PLUGIN_ROOT: toBash(PLUGIN_ROOT), HOME: toBash(home), USERPROFILE: home },
        windowsHide: true,
      },
    );
    expect(JSON.parse(dispatchRun.stdout).decision).toBe("block");
  });
});
