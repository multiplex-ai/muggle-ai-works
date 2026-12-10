import { describe, it, expect } from "vitest";
import { SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON } from "../../guardrails/constants.js";
import { E2eSkipCode } from "../../e2e-skip/types.js";
import {
  createHookHome,
  createWalkthroughProbeGhStub,
  providerFreeEnvironment,
  runGuardrailCli,
  writeGuardrailState,
} from "./hook-harness/hookHarness.js";

const PR_URL = "https://github.com/o/r/pull/9";
const SKIP_CHANGE = { repo: "github.com/o/r", branch: "fix-login" };

function runSessionNamedSettle(sessionId: string, prBranch: string): string {
  const home = createHookHome("gr-settle-skip-");
  writeGuardrailState(home, {
    sessionId: sessionId,
    prsHandled: [PR_URL],
    e2eSkipped: true,
    e2eSkipDeclaration: { code: E2eSkipCode.NoWebSurface, detail: "an earlier change's CLI with no web app" },
    e2eSkipVerifiedChange: SKIP_CHANGE,
    prChanges: { [PR_URL]: { ...SKIP_CHANGE, branch: prBranch } },
  });
  return runGuardrailCli({
    home: home,
    cliArgs: ["settle-walkthrough-skipped", PR_URL, sessionId],
    stdin: "{}",
    env: providerFreeEnvironment(createWalkthroughProbeGhStub()),
  }).stdout;
}

describe("settle-walkthrough-skipped named by session", () => {
  // A skipped walkthrough is never rewritten, so a reason stamped on the wrong PR stays there for good.
  it("declines to put the session's skip on a PR of another change", () => {
    expect(JSON.parse(runSessionNamedSettle("settle-other-change", "fix-export"))).toEqual({
      settled: false,
      reason: SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON,
    });
  });

  it("does not decline a PR of the skip's own change", () => {
    expect(JSON.parse(runSessionNamedSettle("settle-own-change", SKIP_CHANGE.branch)).reason).not.toBe(
      SKIP_DECLARED_FOR_ANOTHER_CHANGE_REASON,
    );
  });
});
