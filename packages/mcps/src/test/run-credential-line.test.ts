/**
 * The report line a run that could not sign in carries, so the calling agent acts on the step, the site, missing or
 * rejected with the typed code, and the fix instead of a hang or a generic timeout.
 */
import { describe, expect, it } from "vitest";

import {
  InputRequestKindEnum,
  UserHandoverOutcomeEnum,
  UserHandoverStateEnum,
} from "../mcp/local/services/studio-user-handover-types.js";
import { ExecuteTestGenerationInputSchema, ExecuteReplayInputSchema } from "../mcp/local/contracts/project-schemas.js";
import type { IRunResult } from "../mcp/local/types/run-result-storage-types.js";
import { formatRunCredentialLine } from "../mcp/tools/local/run-credential-line.js";
import { formatRunOutcomeLines } from "../mcp/tools/local/run-outcome-lines.js";

const buildStoredRun = (overrides: Partial<IRunResult>): IRunResult =>
  ({
    id: "run-1",
    runType: "generation",
    status: "failed",
    createdAt: "2026-12-30T00:00:00.000Z",
    updatedAt: "2026-12-30T00:00:00.000Z",
    ...overrides,
  }) as IRunResult;

const withSummaryFailure = (reason: { text: string; type: string }, stepCount = 4): unknown => ({
  status: "goal_unachievable",
  steps: Array.from({ length: stepCount }, (_unused, stepIndex) => ({ stepIndex: stepIndex })),
  summaryStep: { structuredSummary: { status: "goal_unachievable", failure: { reason: reason } } },
});

describe("formatRunCredentialLine", () => {
  it("names the step, the site, the missing account with needs_account, and the fix for a not-interactive account step", () => {
    const storedRun = buildStoredRun({
      runType: "replay",
      userHandover: {
        state: UserHandoverStateEnum.Ended,
        instruction: "Sign in",
        stepNumber: 4,
        startedAt: "t",
        outcome: UserHandoverOutcomeEnum.NotInteractive,
        inputRequest: { kind: InputRequestKindEnum.Account, prompt: "Your sign-in", site: "app.example.com" },
      },
    });

    expect(formatRunCredentialLine(storedRun)).toBe(
      "**Credentials:** Step 4 needs an account for app.example.com: no account was given (needs_account). Attach one to the project as a secret or secret group and rerun, or rerun interactively with muggle-browser-task to enter it yourself.",
    );
  });

  it("names a payment card step, and the site generically when the step named none", () => {
    const storedRun = buildStoredRun({
      userHandover: {
        state: UserHandoverStateEnum.Ended,
        instruction: "Enter a card",
        stepNumber: 7,
        startedAt: "t",
        outcome: UserHandoverOutcomeEnum.NotInteractive,
        inputRequest: { kind: InputRequestKindEnum.PaymentCard, prompt: "Card" },
      },
    });

    expect(formatRunCredentialLine(storedRun)).toContain("Step 7 needs a payment card for the site: no card was given (needs_account).");
  });

  it("formats each typed credential reason from Studio's summary, missing or rejected, with its fix", () => {
    const expectations: Array<[string, string, string]> = [
      ["needs_account", "no account was given", "Attach an account to the project as a secret or secret group and rerun"],
      ["invalid_credentials", "the site rejected the account given", "Fix the account attached to the project"],
      ["account_blocked", "the site locked the account given", "Unlock the account on the site"],
      ["account_disabled", "the site disabled the account given", "Restore the account on the site"],
    ];
    for (const [code, problem, nextAction] of expectations) {
      const storedRun = buildStoredRun({
        studioReturnedResult: withSummaryFailure({ text: '"Sign in to continue" on app.example.com.', type: code }),
      });
      const credentialLine = formatRunCredentialLine(storedRun);
      expect(credentialLine).toContain(`**Credentials:** Step 4: ${problem} (${code}). "Sign in to continue" on app.example.com.`);
      expect(credentialLine).toContain(nextAction);
    }
  });

  it("leaves out the step when the stored run does not say which one stopped it", () => {
    const storedRun = buildStoredRun({
      runType: "replay",
      studioReturnedResult: withSummaryFailure({ text: "app.example.com rejected the password", type: "invalid_credentials" }),
    });

    expect(formatRunCredentialLine(storedRun)).toMatch(
      /^\*\*Credentials:\*\* The site rejected the account given \(invalid_credentials\)\. app\.example\.com rejected the password\. Fix /,
    );
  });

  it("stays empty for a run that passed, failed for another reason, or ended on a non-credential handover", () => {
    expect(
      formatRunCredentialLine(
        buildStoredRun({ status: "passed", studioReturnedResult: withSummaryFailure({ text: "x", type: "needs_account" }) }),
      ),
    ).toBe("");
    expect(
      formatRunCredentialLine(
        buildStoredRun({ studioReturnedResult: withSummaryFailure({ text: "No export button", type: "feature_absent" }) }),
      ),
    ).toBe("");
    expect(
      formatRunCredentialLine(
        buildStoredRun({
          userHandover: {
            state: UserHandoverStateEnum.Ended,
            instruction: "Type the code your phone received",
            stepNumber: 3,
            startedAt: "t",
            outcome: UserHandoverOutcomeEnum.NotInteractive,
          },
        }),
      ),
    ).toBe("");
  });

  it("is shown beside the verdict in the execute and run-result reports", () => {
    const storedRun = buildStoredRun({
      studioReturnedResult: withSummaryFailure({ text: '"Log in" wall on app.example.com', type: "needs_account" }),
    });

    expect(formatRunOutcomeLines(storedRun).slice(0, 2)).toEqual([
      "**Studio Verdict:** Goal Not Achievable (goal_unachievable)",
      expect.stringMatching(/^\*\*Credentials:\*\* Step 4: no account was given \(needs_account\)\./),
    ]);
  });
});

describe("the execute tools' interactive switch", () => {
  it("reads a missing, false or malformed value as off instead of refusing the call, and true as on", () => {
    for (const InputSchema of [ExecuteTestGenerationInputSchema, ExecuteReplayInputSchema]) {
      const shape = InputSchema.shape.interactive;
      expect(shape.parse(undefined)).toBeUndefined();
      expect(shape.parse(false)).toBe(false);
      expect(shape.parse("true")).toBeUndefined();
      expect(shape.parse(1)).toBeUndefined();
      expect(shape.parse(true)).toBe(true);
    }
  });
});
