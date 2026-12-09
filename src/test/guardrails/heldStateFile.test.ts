import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdtempSync, readdirSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { commitStateMutation } from "../../guardrails/stateCommit.js";
import { commitState } from "../../guardrails/sessionState.js";
import { startBackgroundJob } from "../../guardrails/backgroundJob.js";
import { DEFERRED_STATE_MUTATION_INFIX } from "../../guardrails/constants.js";
import { HeldFileReplaceError } from "../../guardrails/store/types.js";
import { GuardrailBackgroundJob, StateMutationKind, type StateMutation } from "../../guardrails/types.js";

const HELD_STATE_FILE_NAME = "held.json";

// Only the session's state file is held; a deferred entry is a fresh name nothing holds.
vi.mock("../../guardrails/store/atomicReplace.js", async (importOriginal) => {
  const actualModule = await importOriginal<typeof import("../../guardrails/store/atomicReplace.js")>();
  return {
    replaceFileSync: (stagingPath: string, targetPath: string): void => {
      if (targetPath.endsWith(HELD_STATE_FILE_NAME)) throw new HeldFileReplaceError(targetPath, new Error("EPERM"));
      actualModule.replaceFileSync(stagingPath, targetPath);
    },
  };
});

vi.mock("../../guardrails/backgroundJob.js", () => ({ startBackgroundJob: vi.fn() }));

const unitTestsGreen: StateMutation = { kind: StateMutationKind.Fields, fields: { unitTestsGreen: true } };

describe("a session state file another process holds", () => {
  let stateDir: string;

  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "gr-held-state-"));
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    stateDir = join(home, ".muggle-ai", "guardrails");
    vi.mocked(startBackgroundJob).mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("makes commitState return undefined, writing nothing", () => {
    expect(commitState("held", (state) => ({ ...state, unitTestsGreen: true }), stateDir)).toBeUndefined();
    expect(existsSync(join(stateDir, HELD_STATE_FILE_NAME))).toBe(false);
  });

  it("defers the mutation and starts the detached commit, still returning the state the hook acts on", () => {
    expect(commitStateMutation("held", unitTestsGreen)).toMatchObject({ unitTestsGreen: true });
    expect(readdirSync(stateDir).filter((name) => name.includes(DEFERRED_STATE_MUTATION_INFIX))).toHaveLength(1);
    expect(startBackgroundJob).toHaveBeenCalledWith(GuardrailBackgroundJob.CommitDeferredState, ["held"]);
  });
});
