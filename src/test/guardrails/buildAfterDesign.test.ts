import { describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  applyBuildHolds,
  buildAfterDesignDecision,
  findOwedDesignBuilds,
  heldBuildPrNumbersIn,
  isMergedDesignRecord,
} from "../../guardrails/buildAfterDesign.js";
import {
  BuildAfterDesignAction,
  BuildNotStartedReason,
  type GuardrailState,
  type LedgerDesignRecord,
} from "../../guardrails/types.js";

const PR_URL = "https://github.com/acme/brain/pull/722";
const state = (fields: Partial<GuardrailState> = {}): GuardrailState =>
  ({ sessionId: "design-session", ...fields }) as GuardrailState;

function designRecord(fields: Partial<LedgerDesignRecord> = {}): LedgerDesignRecord {
  return {
    pr: `acme/brain#722 ${PR_URL}`,
    state: "merged",
    title: "Local-mode charging design",
    designSpec: true,
    designBuilds: [{ spec: "docs/designs/local-mode-charging.md", buildSlug: "local-mode-charging", startedAt: null, decision: null }],
    ...fields,
  };
}

const emptySessionsDir = (): string => mkdtempSync(join(tmpdir(), "design-sessions-"));

describe("isMergedDesignRecord", () => {
  it("counts a merged record cleanup flagged, or one titled as a design PR", () => {
    expect(isMergedDesignRecord(designRecord())).toBe(true);
    expect(isMergedDesignRecord({ pr: PR_URL, state: "merged", title: "[DESIGN] Local-mode charging" })).toBe(true);
  });

  it("ignores a closed design and an ordinary merged PR", () => {
    expect(isMergedDesignRecord(designRecord({ state: "closed" }))).toBe(false);
    expect(isMergedDesignRecord({ pr: PR_URL, state: "merged", title: "Fix login" })).toBe(false);
  });
});

describe("findOwedDesignBuilds", () => {
  it("owes a listed build with no startedAt, naming a forward cycle when no build slot exists", () => {
    const [owed] = findOwedDesignBuilds([designRecord()], emptySessionsDir());
    expect(owed).toMatchObject({ prUrl: PR_URL, prNumber: 722, buildSlug: "local-mode-charging" });
    expect(owed.dispatchArguments).toBe(
      `build design ${PR_URL} spec=docs/designs/local-mode-charging.md slug=local-mode-charging`,
    );
  });

  it("names a resume when the build slot already exists", () => {
    const sessionsDir = emptySessionsDir();
    mkdirSync(join(sessionsDir, "local-mode-charging"));
    writeFileSync(join(sessionsDir, "local-mode-charging", "state.md"), "Design: finalized — design PR merged\n");
    expect(findOwedDesignBuilds([designRecord()], sessionsDir)[0].dispatchArguments).toBe("resume slug=local-mode-charging");
  });

  it("owes nothing once the build is recorded started", () => {
    const started = designRecord({
      designBuilds: [{ spec: "docs/designs/local-mode-charging.md", buildSlug: "local-mode-charging", startedAt: "2026-12-30T10:00:00Z" }],
    });
    expect(findOwedDesignBuilds([started], emptySessionsDir())).toEqual([]);
  });

  // Under ask the owner's answer, or the watch expiring, settles the build; an always gate set later owes nothing for it.
  it("owes nothing for a build the ask decision settled as declined or expired", () => {
    for (const reason of Object.values(BuildNotStartedReason)) {
      const settled = designRecord({
        designBuilds: [{ spec: "docs/designs/local-mode-charging.md", buildSlug: "local-mode-charging", startedAt: null, decision: "build-after-design", notStarted: reason }],
      });
      expect(findOwedDesignBuilds([settled], emptySessionsDir())).toEqual([]);
    }
  });

  it("owes nothing once the build slot records Stage 3 done", () => {
    const sessionsDir = emptySessionsDir();
    mkdirSync(join(sessionsDir, "local-mode-charging", "iterations"), { recursive: true });
    writeFileSync(join(sessionsDir, "local-mode-charging", "iterations", "001.md"), "Stage 3 done — feat committed\n");
    expect(findOwedDesignBuilds([designRecord()], sessionsDir)).toEqual([]);
  });

  it("owes the whole PR when a design record lists no builds", () => {
    const [owed] = findOwedDesignBuilds([{ pr: { ref: "acme/brain#828", url: "https://github.com/acme/brain/pull/828" }, state: "merged", title: "[DESIGN] Wallet" }], emptySessionsDir());
    expect(owed).toMatchObject({ prNumber: 828, prUrl: "https://github.com/acme/brain/pull/828" });
    expect(owed.dispatchArguments).toContain("slug=<build-slug>");
  });
});

describe("buildAfterDesignDecision", () => {
  const owed = findOwedDesignBuilds([designRecord()], emptySessionsDir());

  it("blocks under always and counts the block", () => {
    const decision = buildAfterDesignDecision(state(), owed, "always");
    expect(decision.action).toBe(BuildAfterDesignAction.Block);
    expect(decision.blockCount).toBe(1);
  });

  it("treats an unresolved preference as the always default", () => {
    expect(buildAfterDesignDecision(state(), owed, undefined).action).toBe(BuildAfterDesignAction.Block);
  });

  it.each(["ask", "never"])("passes under %s", (preferenceValue) => {
    expect(buildAfterDesignDecision(state(), owed, preferenceValue).action).toBe(BuildAfterDesignAction.None);
  });

  it("passes when the user held the PR", () => {
    expect(buildAfterDesignDecision(state({ buildHeldPrNumbers: [722] }), owed, "always").action).toBe(BuildAfterDesignAction.None);
  });

  it("passes when nothing is owed", () => {
    expect(buildAfterDesignDecision(state(), [], "always").action).toBe(BuildAfterDesignAction.None);
  });
});

describe("build holds", () => {
  const typed = (text: string) => JSON.stringify({ type: "user", origin: { kind: "human" }, message: { role: "user", content: text } });

  it("reads HOLD BUILD #<n> only from turns the user typed", () => {
    const transcript = [
      typed("HOLD BUILD #722 until the pricing review"),
      JSON.stringify({ type: "assistant", message: { role: "assistant", content: "HOLD BUILD #828" } }),
    ].join("\n");
    expect(heldBuildPrNumbersIn(transcript)).toEqual([722]);
  });

  it("keeps the same state reference when no hold is new", () => {
    const held = state({ buildHeldPrNumbers: [722] });
    expect(applyBuildHolds(held, [722])).toBe(held);
    expect(applyBuildHolds(held, [828]).buildHeldPrNumbers).toEqual([722, 828]);
  });
});
