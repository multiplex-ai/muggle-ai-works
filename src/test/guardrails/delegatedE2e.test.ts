import { describe, it, expect } from "vitest";
import {
  applyE2eDelegation,
  detectBackgroundAcceptanceDispatch,
  detectBackgroundDelegation,
  detectBackgroundDoRunnerDispatch,
  isE2eDelegationInFlight,
  withoutDelegatedPrs,
} from "../../guardrails/delegatedE2e";
import { DELEGATED_DO_RUN_WINDOW_MS, DELEGATED_E2E_WINDOW_MS } from "../../guardrails/constants";
import { debugGateDecision } from "../../guardrails/debugPath";
import { e2eGateDecision, E2eGateAction } from "../../guardrails/shouldRunE2E";
import { DebugGateAction, type GuardrailState, type HookInput } from "../../guardrails/types";

const PR_A = "https://github.com/o/r/pull/1";
const PR_B = "https://github.com/o/other/pull/2";
const MR_C = "https://gitlab.com/g/p/-/merge_requests/3";
const DISPATCHED_AT = 1_000_000;

function dispatch(overrides: Partial<HookInput> = {}, prompt = `Run E2E for ${PR_A}`): HookInput {
  return {
    session_id: "s",
    tool_name: "Agent",
    tool_input: { subagent_type: "muggle:acceptance-tester", prompt: prompt },
    tool_response: { output: "Async agent launched successfully." },
    ...overrides,
  };
}

function delegatedState(prUrls: string[], overrides: Partial<GuardrailState> = {}): GuardrailState {
  const base: GuardrailState = { sessionId: "s", prsHandled: [PR_A, PR_B], ...overrides };
  return applyE2eDelegation(base, { dispatchedAt: DISPATCHED_AT, prUrls: prUrls });
}

describe("detectBackgroundAcceptanceDispatch", () => {
  it("records a background acceptance-tester and the PRs its brief names, once each", () => {
    const prompt = `Change A: ${PR_A}/files, again ${PR_A}, sibling ${MR_C}`;
    expect(detectBackgroundAcceptanceDispatch(dispatch({}, prompt))).toEqual([PR_A, MR_C]);
  });

  it("records a brief that predates its PR with no PRs at all", () => {
    expect(detectBackgroundAcceptanceDispatch(dispatch({}, "Run Stage 6 for slug fix-login"))).toEqual([]);
  });

  it("accepts the bare agent name and the older Task tool", () => {
    const bare = dispatch({ tool_name: "Task", tool_input: { subagent_type: "acceptance-tester", prompt: PR_A } });
    expect(detectBackgroundAcceptanceDispatch(bare)).toEqual([PR_A]);
  });

  it("ignores every other agent, and tools that dispatch none", () => {
    const builder = dispatch({ tool_input: { subagent_type: "muggle:visual-walkthrough-builder", prompt: PR_A } });
    expect(detectBackgroundAcceptanceDispatch(builder)).toBeNull();
    expect(detectBackgroundAcceptanceDispatch(dispatch({ tool_name: "Bash" }))).toBeNull();
  });

  it("ignores a foreground dispatch, which returned with the agent's report and is already over", () => {
    const finished = dispatch({ tool_response: { output: "## Test Summary\n- **Verdict:** PASS" } });
    expect(detectBackgroundAcceptanceDispatch(finished)).toBeNull();
  });

  it("ignores a dispatch the host rejected", () => {
    expect(detectBackgroundAcceptanceDispatch(dispatch({ tool_response: { output: '"isError": true' } }))).toBeNull();
  });
});

describe("delegation window", () => {
  it("counts a dispatch as in flight until the window closes", () => {
    const state = delegatedState([]);
    expect(isE2eDelegationInFlight(state, DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS - 1)).toBe(true);
    expect(isE2eDelegationInFlight(state, DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS)).toBe(false);
    expect(isE2eDelegationInFlight({ sessionId: "s", prsHandled: [] }, DISPATCHED_AT)).toBe(false);
  });

  it("drops closed delegations when a new one is recorded", () => {
    const later = DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS + 1;
    const next = applyE2eDelegation(delegatedState([PR_A]), { dispatchedAt: later, prUrls: [PR_B] });
    expect(next.e2eDelegations).toEqual([{ dispatchedAt: later, prUrls: [PR_B] }]);
  });

  it("sets aside only the PRs whose own run is in flight", () => {
    const state = delegatedState([PR_A]);
    expect(withoutDelegatedPrs([PR_A, PR_B], state, DISPATCHED_AT + 1)).toEqual([PR_B]);
    expect(withoutDelegatedPrs([PR_A, PR_B], state, DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS)).toEqual([PR_A, PR_B]);
  });
});

describe("gates while a background run is in flight", () => {
  it("holds the E2E gate off, so the main session is never steered into a second browser run", () => {
    const owed = delegatedState([], { unitTestsGreen: true });
    expect(e2eGateDecision(owed, undefined, DISPATCHED_AT + 1).action).toBe(E2eGateAction.None);
    expect(e2eGateDecision(owed, undefined, DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS).action).toBe(E2eGateAction.Block);
  });

  it("holds the debug-path gate off while the agent debugs its own failed runs", () => {
    const failed = delegatedState([], { failedRuns: ["run-1"] });
    expect(debugGateDecision(failed, undefined, DISPATCHED_AT + 1).action).toBe(DebugGateAction.None);
    expect(debugGateDecision(failed, undefined, DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS).action).toBe(
      DebugGateAction.Block,
    );
  });
});

describe("detectBackgroundDoRunnerDispatch", () => {
  const brief = [
    "Mode: forward",
    "Slug: fix-login",
    "Branch: users/me/fix-login",
    "Task: fix the login redirect",
  ].join("\n");

  function doRunnerDispatch(overrides: Partial<HookInput> = {}, prompt = brief): HookInput {
    return dispatch({ tool_input: { subagent_type: "muggle:do-runner", prompt: prompt }, ...overrides });
  }

  it("records a background do-runner keyed by the branch its brief names, on the longer window", () => {
    expect(detectBackgroundDoRunnerDispatch(doRunnerDispatch(), DISPATCHED_AT)).toEqual({
      dispatchedAt: DISPATCHED_AT,
      prUrls: [],
      branchPrefixes: ["users/me/fix-login"],
      windowMs: DELEGATED_DO_RUN_WINDOW_MS,
    });
  });

  it("reads a bulleted or backticked Branch line, and the PR a resumed cycle already has", () => {
    const resumed = `Mode: resume\n- Branch: \`users/me/fix-login\`\nPR ${PR_A}`;
    const delegation = detectBackgroundDoRunnerDispatch(doRunnerDispatch({}, resumed), DISPATCHED_AT);
    expect(delegation?.branchPrefixes).toEqual(["users/me/fix-login"]);
    expect(delegation?.prUrls).toEqual([PR_A]);
  });

  it("ignores a do-runner that already returned its report, and every other agent", () => {
    const finished = doRunnerDispatch({ tool_response: { output: "DO-RUNNER REPORT\nSlug: fix-login" } });
    expect(detectBackgroundDoRunnerDispatch(finished, DISPATCHED_AT)).toBeNull();
    expect(detectBackgroundDoRunnerDispatch(dispatch(), DISPATCHED_AT)).toBeNull();
  });

  it("is what detectBackgroundDelegation records for a do-runner, beside the acceptance-tester's PR list", () => {
    expect(detectBackgroundDelegation(doRunnerDispatch(), DISPATCHED_AT)?.branchPrefixes).toEqual(["users/me/fix-login"]);
    expect(detectBackgroundDelegation(dispatch(), DISPATCHED_AT)).toEqual({ dispatchedAt: DISPATCHED_AT, prUrls: [PR_A] });
    expect(detectBackgroundDelegation(dispatch({ tool_name: "Bash" }), DISPATCHED_AT)).toBeNull();
  });
});

describe("do-runner delegation", () => {
  const doRunnerState = (): GuardrailState =>
    applyE2eDelegation(
      {
        sessionId: "s",
        prsHandled: [PR_A, PR_B, MR_C],
        prChanges: {
          [PR_A]: { repo: "o/r", branch: "users/me/fix-login" },
          [PR_B]: { repo: "o/other", branch: "users/me/fix-login-design" },
          [MR_C]: { repo: "g/p", branch: "users/me/other-change" },
        },
      },
      { dispatchedAt: DISPATCHED_AT, prUrls: [], branchPrefixes: ["users/me/fix-login"], windowMs: DELEGATED_DO_RUN_WINDOW_MS },
    );

  it("sets aside every PR opened on a branch its brief claims, design branch included, and nothing else", () => {
    expect(withoutDelegatedPrs([PR_A, PR_B, MR_C], doRunnerState(), DISPATCHED_AT + 1)).toEqual([MR_C]);
  });

  it("stays in flight past the acceptance-tester window, until its own window closes", () => {
    const state = doRunnerState();
    expect(isE2eDelegationInFlight(state, DISPATCHED_AT + DELEGATED_E2E_WINDOW_MS)).toBe(true);
    expect(isE2eDelegationInFlight(state, DISPATCHED_AT + DELEGATED_DO_RUN_WINDOW_MS)).toBe(false);
    expect(withoutDelegatedPrs([PR_A, MR_C], state, DISPATCHED_AT + DELEGATED_DO_RUN_WINDOW_MS)).toEqual([PR_A, MR_C]);
  });
});
