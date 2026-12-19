import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const toBash = (p: string) => p.replace(/\\/g, "/");

const scriptPath = toBash(
  fileURLToPath(new URL("../../../plugin/scripts/gc-state.sh", import.meta.url)),
);

let hasBash = false;
try {
  execFileSync("bash", ["-c", "true"], { stdio: "ignore" });
  hasBash = true;
} catch {
  // bash unavailable — the suite below skips
}

const daysAgo = (n: number): Date => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

const OPEN_PRS_JSON = '[{"url":"https://github.com/o/r/pull/1","state":"open"}]';
const FINALIZED_RESULT_MARKDOWN = "# Result\n\n**Final state:** merged\n";

function seedFile(path: string, ageDays: number, content = "x"): void {
  writeFileSync(path, content);
  const t = daysAgo(ageDays);
  utimesSync(path, t, t);
}

describe.skipIf(!hasBash)("gc-state.sh", () => {
  it("prunes only stale ephemeral state, keeping fresh files and open slots", () => {
    const home = mkdtempSync(join(tmpdir(), "muggle-gc-home-"));
    const guardrails = join(home, ".muggle-ai", "guardrails");
    const sessions = join(home, ".muggle-ai", "muggle-do", "sessions");
    mkdirSync(guardrails, { recursive: true });
    mkdirSync(sessions, { recursive: true });

    const oldJson = join(guardrails, "old-session.json");
    const freshJson = join(guardrails, "fresh-session.json");
    seedFile(oldJson, 20);
    seedFile(freshJson, 1);

    // Finalized + old → pruned. Finalized + fresh → kept. Open + old → kept, a seeded result.md included.
    const termOld = join(sessions, "terminal-old");
    const termFresh = join(sessions, "terminal-fresh");
    const openOld = join(sessions, "open-old");
    const seededOpenOld = join(sessions, "seeded-open-old");
    const closedOutOld = join(sessions, "closed-out-old");
    for (const [dir, age, prsJson, resultMarkdown] of [
      [termOld, 40, OPEN_PRS_JSON, FINALIZED_RESULT_MARKDOWN],
      [termFresh, 1, OPEN_PRS_JSON, FINALIZED_RESULT_MARKDOWN],
      [openOld, 40, OPEN_PRS_JSON, undefined],
      [seededOpenOld, 40, OPEN_PRS_JSON, "# Result\n\n**Final state:** open\n"],
      [closedOutOld, 40, '[{"url":"https://github.com/o/r/pull/2","state":"closed"}]', "# Result\n"],
    ] as const) {
      mkdirSync(dir, { recursive: true });
      seedFile(join(dir, "prs.json"), age, prsJson);
      if (resultMarkdown !== undefined) seedFile(join(dir, "result.md"), age, resultMarkdown);
    }

    execFileSync("bash", [scriptPath], {
      env: { ...process.env, HOME: toBash(home), MUGGLE_STATE_GC_FORCE: "1" },
      stdio: "ignore",
    });

    expect(existsSync(oldJson)).toBe(false);
    expect(existsSync(freshJson)).toBe(true);
    expect(existsSync(termOld)).toBe(false);
    expect(existsSync(termFresh)).toBe(true);
    expect(existsSync(openOld)).toBe(true);
    expect(existsSync(seededOpenOld)).toBe(true);
    expect(existsSync(closedOutOld)).toBe(false);
  }, 30_000);

  it("never prunes the running session's guardrails file, however old", () => {
    const home = mkdtempSync(join(tmpdir(), "muggle-gc-home-"));
    const guardrails = join(home, ".muggle-ai", "guardrails");
    mkdirSync(guardrails, { recursive: true });

    const sessionId = "live-session-abc";
    const liveJson = join(guardrails, `${sessionId}.json`);
    const deadJson = join(guardrails, "dead-session.json");
    seedFile(liveJson, 60); // ancient, but it belongs to the running session
    seedFile(deadJson, 60); // equally ancient, nobody's live session

    execFileSync("bash", [scriptPath], {
      env: { ...process.env, HOME: toBash(home), MUGGLE_STATE_GC_FORCE: "1" },
      input: JSON.stringify({ session_id: sessionId }),
      stdio: ["pipe", "ignore", "ignore"],
    });

    expect(existsSync(liveJson)).toBe(true); // refreshed on start → immune
    expect(existsSync(deadJson)).toBe(false); // inactive 60d → collected
  }, 30_000);

  it("prunes a dispatcher claim an hour after its call, keeping a fresh one", () => {
    const home = mkdtempSync(join(tmpdir(), "muggle-gc-home-"));
    const claims = join(home, ".muggle-ai", "guardrails", "claims");
    mkdirSync(claims, { recursive: true });
    const staleClaim = join(claims, "PostToolUse-toolu_stale");
    const freshClaim = join(claims, "PostToolUse-toolu_fresh");
    writeFileSync(staleClaim, "");
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(staleClaim, twoHoursAgo, twoHoursAgo);
    writeFileSync(freshClaim, "");

    execFileSync("bash", [scriptPath], {
      env: { ...process.env, HOME: toBash(home), MUGGLE_STATE_GC_FORCE: "1" },
      stdio: "ignore",
    });

    expect(existsSync(staleClaim)).toBe(false);
    expect(existsSync(freshClaim)).toBe(true);
  }, 30_000);

  it("is a no-op when the TTL marker is fresh (gate closed)", () => {
    const home = mkdtempSync(join(tmpdir(), "muggle-gc-home-"));
    const guardrails = join(home, ".muggle-ai", "guardrails");
    const markerDir = join(home, ".cache", "muggle");
    mkdirSync(guardrails, { recursive: true });
    mkdirSync(markerDir, { recursive: true });
    writeFileSync(join(markerDir, "state-gc-checked"), ""); // fresh marker

    const oldJson = join(guardrails, "old-session.json");
    seedFile(oldJson, 20);

    execFileSync("bash", [scriptPath], {
      env: { ...process.env, HOME: toBash(home) }, // no FORCE → honor the gate
      stdio: "ignore",
    });

    expect(existsSync(oldJson)).toBe(true); // gate closed, nothing pruned
  }, 30_000);
});
