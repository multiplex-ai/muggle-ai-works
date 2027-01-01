import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { fileURLToPath } from "url";
import { join } from "path";
import type { GuardrailState } from "../../guardrails/types.js";
import { E2eSkipCode } from "../../e2e-skip/types.js";
import { commandsForSlot, loadHooksManifest } from "./footprint/footprint.js";
import { HookEvent } from "./footprint/types.js";
import { SHELL_RECORDER_SCRIPTS } from "./support/constants.js";
import { wrapperPayloadPrefilter } from "./support/wrapperPrefilter.js";

// Each bash wrapper re-encodes, in shell, the payloads its guardrails.mjs
// subcommand acts on. Nothing ties the two together, so a marker a gate's own
// instruction tells the user to run can be short-circuited before Node ever
// sees it — the failure that made MUGGLE_WATCH_SKIP and MUGGLE_WALKTHROUGH_SKIP
// dead tokens while the gates kept demanding them. These assertions run on every
// platform; the end-to-end wrapper runs in hook-execution.test.ts are bash-only.
const SCRIPTS = fileURLToPath(new URL("../../../plugin/scripts", import.meta.url));
const GUARDRAIL_SOURCE = fileURLToPath(new URL("../../guardrails", import.meta.url));

// src/guardrails/ groups related units into purpose folders, so a scan that
// only reads top-level entries goes blind to anything nested — and a skip
// marker the gates advertise but the scan cannot see is the dead-escape-hatch
// bug these assertions exist to catch.
function guardrailSourceFiles(dir: string = GUARDRAIL_SOURCE): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? guardrailSourceFiles(join(dir, entry.name))
      : [join(dir, entry.name)],
  );
}


const commandPayload = (command: string): string =>
  JSON.stringify({ tool_name: "Bash", tool_input: { command: command } });

const outputPayload = (stderr: string): string =>
  JSON.stringify({ tool_name: "Bash", tool_response: { stderr: stderr } });

// An unrelated command whose output quotes every trigger the command-keyed pre-filters look for, as a `git log` or
// a `cat` of a skill file does. The detectors judge the command alone, so none of it may start Node.
const unrelatedCommandQuotingTriggersPayload = JSON.stringify({
  tool_name: "Bash",
  tool_input: { command: "git log -5" },
  tool_response: {
    stdout:
      "gh pr create --fill; gh pr comment 1; resolveReviewThread; reviewThreads; MUGGLE_REPLY_SKIP; " +
      "issues/comments/12; muggle-local-execute-replay; acceptance-tester",
  },
});

describe("command-keyed pre-filters ignore triggers quoted in a command's output", () => {
  it.each([
    "guardrail-pr-opened.sh",
    "guardrail-report-format.sh",
    "guardrail-walkthrough-heading.sh",
    "guardrail-resolve-gate.sh",
    "guardrail-record-comment-replies.sh",
    "guardrail-record-stage-signals.sh",
    "guardrail-record-delegation.sh",
    "guardrail-classify-gate.sh",
    "guardrail-walkthrough-progress.sh",
    "guardrail-walkthrough-rerun.sh",
  ])("%s short-circuits", (wrapperScriptName) => {
    expect(wrapperPayloadPrefilter(wrapperScriptName).test(unrelatedCommandQuotingTriggersPayload)).toBe(false);
  });
});

describe("record-tests pre-filter reaches every payload the recorder acts on", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-record-tests.sh");
  const reaching: Array<[string, string]> = [
    ["a unit-test run", commandPayload("pnpm test")],
    ["a muggle replay tool call", JSON.stringify({ tool_name: "mcp__muggle__muggle-local-execute-replay" })],
    ["a walkthrough posted as a PR comment", commandPayload("gh pr comment 7 --body-file walkthrough.md")],
    [
      "a walkthrough edited into an existing comment",
      commandPayload("gh api --method PATCH repos/o/r/issues/comments/12345 --input walkthrough.json"),
    ],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  // Derived from the source rather than listed here, so a marker added to a
  // future gate is covered the moment it exists — listing them by hand is how
  // the pre-filter came to know only MUGGLE_E2E_SKIP.
  it("spawns Node for every skip marker the guardrails define", () => {
    const markerTokens = new Set(
      guardrailSourceFiles().flatMap(
        (path) => readFileSync(path, "utf-8").match(/MUGGLE_[A-Z0-9_]+_SKIP/g) ?? [],
      ),
    );
    expect(markerTokens.size).toBeGreaterThanOrEqual(3);
    for (const token of markerTokens) {
      expect(prefilter.test(commandPayload(`echo "${token}: reason"`)), token).toBe(true);
    }
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("git log --oneline -5"))).toBe(false);
  });

  // skill-stages is a skill emit's one writer; a second would race it for the session's lock.
  it("short-circuits a muggle-test skill telemetry emit", () => {
    const skillEmit = JSON.stringify({
      tool_name: "mcp__plugin_muggle_muggle__muggle-local-telemetry-skill-emit",
      tool_input: { skillName: "muggle-test" },
    });
    expect(prefilter.test(skillEmit)).toBe(false);
  });

  // Only the command and the tool's name are judged, so the text around them never starts Node.
  it.each([
    [
      "an unrelated command whose output names a test runner",
      JSON.stringify({ tool_name: "Bash", tool_input: { command: "ls" }, tool_response: { stdout: "jest.config.js\nvitest.config.ts\n" } }),
    ],
    [
      "an unrelated command run inside a muggle checkout",
      JSON.stringify({ cwd: "/repo/muggle-ai-works/plugin/scripts/replay", tool_name: "Bash", tool_input: { command: "git status" } }),
    ],
  ])("short-circuits %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(false);
  });
});

describe("pr-terminal pre-filter reaches every payload the detector acts on", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-pr-terminal.sh");
  const reaching: Array<[string, string]> = [
    ["a merge success line", outputPayload("✓ Merged pull request o/r#341 (feat: thing)")],
    ["a squash-merge success line", outputPayload("✓ Squashed and merged pull request o/r#341 (feat: thing)")],
    ["a close success line", outputPayload("✓ Closed pull request o/r#369 (stale)")],
    ["a reopen success line", outputPayload("✓ Reopened pull request o/r#369 (gate fix)")],
    [
      "the watch arm's terminal line",
      JSON.stringify({
        tool_name: "Bash",
        tool_input: { command: "bash pr-watch-arm.sh --slot /s" },
        tool_response: { stdout: "TERMINAL pr=331 state=MERGED" },
      }),
    ],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("git status"))).toBe(false);
  });
});

describe("report-format pre-filter reaches every command the gate can deny", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-report-format.sh");
  const reaching: Array<[string, string]> = [
    ["a new PR comment", commandPayload("gh pr comment 1 --body 'results'")],
    ["a PR description at creation", commandPayload("gh pr create --title x --body y")],
    ["a PR description edit", commandPayload("gh pr edit 1 --body y")],
    [
      "an edit to an existing comment",
      commandPayload("gh api --method PATCH repos/o/r/issues/comments/12345 -f body=@report.md"),
    ],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("git status"))).toBe(false);
  });
});

describe("resolve-gate pre-filter reaches every command the gate can deny", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-resolve-gate.sh");
  const reaching: Array<[string, string]> = [
    [
      "a GitHub thread resolve",
      commandPayload(`gh api graphql -f query='mutation{resolveReviewThread(input:{threadId:"T"}){thread{id}}}'`),
    ],
    [
      "a GitLab discussion resolve",
      commandPayload("glab api --method PUT 'projects/1/merge_requests/2/discussions/a?resolved=true'"),
    ],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("git status"))).toBe(false);
  });
});

describe("draft-pr-gate pre-filter reaches every command the gate can deny", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-draft-pr-gate.sh");
  const reaching: Array<[string, string]> = [
    ["gh pr create --draft", commandPayload("gh pr create --draft --fill")],
    ["gh pr create -d", commandPayload("gh pr create -d --title x")],
    ["gh pr create ending in -d", commandPayload("gh pr create --fill -d")],
    ["gh pr ready --undo", commandPayload("gh pr ready 12 --undo")],
    ["glab mr create --draft", commandPayload("glab mr create --draft --fill")],
    ["glab mr create --wip", commandPayload("glab mr create --wip --fill")],
    ["a GitLab draft title", commandPayload('glab mr create --title "Draft: x" --fill')],
    [
      "the convert-to-draft mutation",
      commandPayload(`gh api graphql -f query='mutation{convertPullRequestToDraft(input:{pullRequestId:"P"}){clientMutationId}}'`),
    ],
    ["a REST draft field", commandPayload("gh api repos/o/r/pulls -F draft=true -f head=b")],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("git status"))).toBe(false);
    expect(prefilter.test(commandPayload("gh pr create --fill"))).toBe(false);
  });
});

describe("pr-opened pre-filter reaches every command the detector acts on", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-pr-opened.sh");
  const reaching: Array<[string, string]> = [
    ["gh pr create", commandPayload("gh pr create --fill")],
    ["gh pr ready", commandPayload("gh pr ready 12")],
    ["glab mr create", commandPayload("glab mr create --fill")],
    ["glab mr update --ready", commandPayload("glab mr update 5 --ready")],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("ls -la"))).toBe(false);
  });
});

describe("record-comment-replies pre-filter reaches every payload the recorder acts on", () => {
  const prefilter = wrapperPayloadPrefilter("guardrail-record-comment-replies.sh");
  const reaching: Array<[string, string]> = [
    [
      "the github unresolved-threads query",
      commandPayload("gh api graphql -f query='{ reviewThreads(first: 100) { nodes { id } } }'"),
    ],
    [
      "the gitlab discussions listing",
      commandPayload("glab api projects/:id/merge_requests/12/discussions --paginate"),
    ],
    [
      "a github threaded reply",
      commandPayload("gh api --method POST repos/o/r/pulls/7/comments/11/replies -f body=x"),
    ],
    [
      "a gitlab discussion note",
      commandPayload("glab api --method POST projects/:id/merge_requests/12/discussions/a1b2/notes -f body=x"),
    ],
  ];

  it.each(reaching)("spawns Node for %s", (_label, payload) => {
    expect(prefilter.test(payload)).toBe(true);
  });

  it("spawns Node for the reply skip marker", () => {
    expect(prefilter.test(commandPayload('echo "MUGGLE_REPLY_SKIP: 11 escalated"'))).toBe(true);
  });

  it("short-circuits an unrelated command", () => {
    expect(prefilter.test(commandPayload("ls -la"))).toBe(false);
  });

  // The claim marks a thread as taken, so a push carries no signal any more and
  // spawning Node on one would be pure waste.
  it("short-circuits a push", () => {
    expect(prefilter.test(commandPayload("git push origin users/stan4/fix"))).toBe(false);
  });
});

// The deny gates run only where Claude Code's `if` rules launch them, so a rule narrower than the gates' own
// pre-filters retires them on exactly the commands they exist for, with nothing failing.
describe("PreToolUse deny-gate if rules launch the gates for every command they act on", () => {
  const manifest = loadHooksManifest();
  const DENY_GATE_SCRIPTS = [
    "guardrail-report-format.sh",
    "guardrail-resolve-gate.sh",
    "guardrail-draft-pr-gate.sh",
    "guardrail-walkthrough-heading.sh",
  ];
  const launchedGateCommands = (toolName: string, command: string): string[] =>
    commandsForSlot(manifest, { event: HookEvent.PreToolUse, toolName: toolName }, { tool_input: { command: command } })
      .map((hook) => hook.command)
      .filter((hookCommand) => DENY_GATE_SCRIPTS.every((script) => hookCommand.includes(script)));

  const reaching = [
    "gh pr comment 1 --body-file report.md",
    'gh pr create --title x --body "## Summary"',
    "gh pr edit 1 --body y",
    "gh api --method PATCH repos/o/r/issues/comments/12345 -f body=@report.md",
    `gh api graphql -f query='mutation{resolveReviewThread(input:{threadId:"T"}){thread{id}}}'`,
    "glab api --method PUT 'projects/1/merge_requests/2/discussions/a?resolved=true'",
    "gh pr create --draft --fill",
    "gh pr ready 12 --undo",
    "glab mr create --draft --fill",
    "cd /repo && gh pr create --fill",
    "GH_TOKEN=x gh pr edit 1 --body y",
    'bash -c "gh pr comment 1 --body-file report.md"',
  ];

  it.each(["Bash", "PowerShell"].flatMap((toolName) => reaching.map((command) => [toolName, command] as const)))(
    "%s: launches the gates for %s",
    (toolName, command) => {
      expect(launchedGateCommands(toolName, command).length).toBeGreaterThan(0);
    },
  );

  it.each(["ls -la", "git status", "pnpm test", "Get-ChildItem | Select-Object -First 1"])(
    "launches nothing for %s",
    (command) => {
      expect(launchedGateCommands("Bash", command)).toEqual([]);
      expect(launchedGateCommands("PowerShell", command)).toEqual([]);
    },
  );
});

// A recorder runs only where an `if` rule launches the dispatcher, and a payload no rule names reaches no recorder
// with nothing failing: a skip marker that never registers keeps its Stop gate demanding an action already taken.
describe("PostToolUse recorder if rules launch the recorders for every command they act on", () => {
  const manifest = loadHooksManifest();
  const launchedRecorderCommands = (toolName: string, command: string): string[] =>
    commandsForSlot(manifest, { event: HookEvent.PostToolUse, toolName: toolName }, { tool_input: { command: command } })
      .map((hook) => hook.command)
      .filter((hookCommand) => SHELL_RECORDER_SCRIPTS.every((script) => hookCommand.includes(script)));

  const skipMarkerCommands = [
    ...new Set(guardrailSourceFiles().flatMap((path) => readFileSync(path, "utf-8").match(/MUGGLE_[A-Z0-9_]+_SKIP/g) ?? [])),
  ].map((token) => `echo "${token}: reason"`);

  const reaching = [
    "gh pr create --fill",
    "gh pr ready 12",
    "glab mr create --fill",
    "glab mr update 5 --ready",
    "gh pr merge 341 --squash",
    "gh pr close 369",
    "gh pr reopen 369",
    "glab mr merge 5",
    "bash plugin/scripts/pr-watch-arm.sh --slot C:/s",
    "bash plugin/scripts/pr-watch-loop.sh --slot C:/s",
    "pnpm test",
    "npm run test -- --watch=false",
    "yarn test",
    "npx jest --ci",
    "npx vitest run",
    "node node_modules/vitest/vitest.mjs run",
    "pytest -q",
    "go test ./...",
    "cargo test",
    "gh pr comment 7 --body-file walkthrough.md",
    "gh pr edit 7 --body-file walkthrough.md",
    "gh api --method PATCH repos/o/r/issues/comments/12345 --input walkthrough.json",
    "gh api graphql -f query='{ reviewThreads(first: 100) { nodes { id } } }'",
    "glab api projects/:id/merge_requests/12/discussions --paginate",
    "gh api --method POST repos/o/r/pulls/7/comments/11/replies -f body=x",
    "glab api --method POST projects/:id/merge_requests/12/discussions/a1b2/notes -f body=x",
    "curl -X POST https://api.github.com/repos/o/r/pulls/7/comments/11/replies -d @reply.json",
    `Invoke-RestMethod -Method Post -Uri https://api.github.com/graphql -Body '{"query":"{ reviewThreads(first: 100) { nodes { id } } }"}'`,
    "Get-Content plugin/skills/muggle-do/SKILL.md",
    "cat ../_shared/debug-failed-run.md",
    "Get-Content ..\\_shared\\STAGE.MD",
    "Set-Location C:\\repo; pnpm test; gh pr create --title Fix --body-file notes.md",
    ...skipMarkerCommands,
  ];

  it.each(reaching)("PowerShell: launches the recorders for %s", (command) => {
    expect(launchedRecorderCommands("PowerShell", command).length).toBeGreaterThan(0);
  });

  it.each(["Get-ChildItem", "git status", "gh run view 123 --log-failed", "Get-Content src/test/hook.test.ts | Select-Object -First 5"])(
    "PowerShell: launches nothing for %s",
    (command) => {
      expect(launchedRecorderCommands("PowerShell", command)).toEqual([]);
    },
  );

  // Claude Code's Bash parser gives up on a command it cannot read statically (an unresolved `$VAR`, a `$(…)`
  // argument, a loop over one) and then launches every Bash variant, so rules per trigger would multiply launches.
  it.each(["ls", 'ls "$PWD"', ...reaching])("Bash: launches the recorders once for %s", (command) => {
    expect(launchedRecorderCommands("Bash", command)).toHaveLength(1);
  });
});

// The Stop gates pre-filter on the per-session state file instead of a payload,
// which couples them to sessionState's exact serialization — key names, the
// two-space indent, and the empty-array form. A renamed field or a changed
// indent would silently retire the gate rather than break it.
describe("state-file pre-filters match the state guardrails.mjs writes", () => {
  // The widest state the type allows — every declared field set, every array
  // non-empty. Typed Required<GuardrailState> so a field added to the state
  // fails to compile until it is represented, and re-checked below against the
  // declaration itself because tsconfig excludes tests from the typecheck.
  const populatedState: Required<GuardrailState> = {
    sessionId: "s",
    generation: 1,
    prsHandled: ["https://github.com/o/r/pull/1"],
    mugglePrs: ["https://github.com/o/r/pull/1"],
    e2eTestedChanges: [{ repo: "github.com/o/r", branch: "feature" }],
    unitTestsGreen: true,
    e2eRun: true,
    isE2eRunFromSkillStart: true,
    isIosRunUnjudged: true,
    e2eSkipped: true,
    e2eSkipCycleScoped: true,
    e2eSkipDeclaration: { code: E2eSkipCode.NoWebSurface, detail: "a CLI with no web app" },
    e2eSkipVerifiedChange: { repo: "github.com/o/r", branch: "fix" },
    e2eSkipCoveredPrs: ["https://github.com/o/r/pull/1"],
    prChanges: { "https://github.com/o/r/pull/1": { repo: "github.com/o/r", branch: "fix" } },
    e2eSkipSettledOnPrs: true,
    e2eBlockCount: 1,
    buildIntentRouted: true,
    muggleBuildEntered: true,
    terminalPending: [7],
    terminalHandled: [7],
    terminalBlockCount: 1,
    watchSkipped: true,
    watchBlockCount: 1,
    watchFollowThroughBlockCount: 1,
    watchHeldPrNumbers: [7],
    buildSkipped: true,
    buildBlockCount: 1,
    walkthroughPostedAt: 1,
    walkthroughPostedPrUrls: ["https://github.com/o/r/pull/1"],
    walkthroughsVerified: true,
    walkthroughSkipped: true,
    walkthroughBlockCount: 1,
    e2eDelegations: [{ dispatchedAt: 1, prUrls: ["https://github.com/o/r/pull/1"] }],
    lastInvokedSkillName: "muggle-do",
    mandatoryStages: ["stages/plan.md"],
    stagesRead: ["stages/plan.md"],
    stageSkipped: true,
    stageBlockCount: 1,
    classifiedTestCaseIds: ["tc-1"],
    classificationSkipped: true,
    failedRuns: ["run-1"],
    debuggedRuns: ["run-1"],
    debugSkipped: true,
    debugBlockCount: 1,
    commentReplySkipped: true,
    commentReplyBlockCount: 1,
    capabilityClaimNudged: true,
    e2eReleased: true,
    terminalReleased: true,
    watchReleased: true,
    walkthroughReleased: true,
    commentReplyReleased: true,
    stageReleased: true,
    debugReleased: true,
    questionGateBlockCount: 1,
    reapedWorkBlockCount: 1,
    buildAfterDesignBlockCount: 1,
    buildHeldPrNumbers: [722],
  };

  // A gate reads "nothing owed" as an empty array and pre-filters on the
  // one-line `"<field>": []` form, which only a drained state serializes.
  const drainedState = Object.fromEntries(
    Object.entries(populatedState).map(([field, value]) => [field, Array.isArray(value) ? [] : value]),
  );
  const serializedStates = [populatedState, drainedState]
    .map((state) => JSON.stringify(state, null, 2))
    .join("\n");

  const declaredStateFields = (): string[] => {
    const declaration = readFileSync(join(GUARDRAIL_SOURCE, "types.ts"), "utf-8").match(
      /export interface GuardrailState \{([^}]+)\}/,
    );
    if (!declaration) throw new Error("GuardrailState is no longer declared in guardrails/types.ts");
    return [...declaration[1].matchAll(/^\s*(\w+)\??:/gm)].map(([, field]) => field);
  };

  const gateSourceBodies = guardrailSourceFiles()
    .filter((path) => !path.endsWith("types.ts"))
    .map((path) => readFileSync(path, "utf-8"));

  const wrapperScriptNames = readdirSync(SCRIPTS).filter(
    (name) => name.startsWith("guardrail-") && name.endsWith(".sh"),
  );

  const statePrefilterLiterals = (wrapperScriptName: string): string[] =>
    [...readFileSync(join(SCRIPTS, wrapperScriptName), "utf-8").matchAll(/guardrail_state_has '([^']+)'/g)].map(
      ([, statePattern]) => statePattern.replaceAll("\\[", "[").replaceAll("\\]", "]"),
    );

  const prefilteredStateField = (literal: string): string => {
    const field = literal.match(/^"(\w+)"/)?.[1];
    if (!field) throw new Error(`pre-filter ${literal} names no state field`);
    return field;
  };

  // Equality, not superset: padding the fixture with an invented field is how a
  // typo'd pre-filter would slip through, and a field the state gains has to be
  // represented here even where the typecheck skips this file.
  it("holds exactly the fields GuardrailState declares", () => {
    expect(Object.keys(populatedState).sort()).toEqual(declaredStateFields().sort());
  });

  it.each(wrapperScriptNames)("%s greps only for shapes the state file can hold", (wrapperScriptName) => {
    for (const literal of statePrefilterLiterals(wrapperScriptName)) {
      expect(serializedStates, `${wrapperScriptName} greps for ${literal}`).toContain(literal);
    }
  });

  // Declaring a field is not writing one. A gate that pre-filters on a field no
  // guardrail ever touches is the dead-escape-hatch bug in state-file form: the
  // grep never matches, so the gate silently never fires.
  it.each(wrapperScriptNames)("%s greps only for fields a gate maintains", (wrapperScriptName) => {
    for (const literal of statePrefilterLiterals(wrapperScriptName)) {
      const field = prefilteredStateField(literal);
      expect(
        gateSourceBodies.some((body) => body.includes(field)),
        `${wrapperScriptName} greps for ${field}, which no guardrail writes`,
      ).toBe(true);
    }
  });

  // A continuation backslash has to end its line. Written as an escaped "n" it
  // still parses, so bash -n and CI stay green while the trailing `n` becomes an
  // extra operand on the preceding grep: the gate then searches a file named `n`
  // in the working directory alongside the state file, and any match there
  // satisfies the pre-filter and silences the gate.
  const BOTCHED_CONTINUATION = /\\n\s*(?:\|\||&&)/;

  it.each(wrapperScriptNames)("%s continues its conditions with a real newline", (wrapperScriptName) => {
    const wrapperBody = readFileSync(join(SCRIPTS, wrapperScriptName), "utf-8");
    const offending = wrapperBody
      .split("\n")
      .filter((line) => BOTCHED_CONTINUATION.test(line));
    expect(offending, `${wrapperScriptName} escapes a line continuation as \\n`).toEqual([]);
  });
});

describe("PostToolUseFailure", () => {
  const launchedFor = (toolName: string): string[] =>
    commandsForSlot(loadHooksManifest(), { event: HookEvent.PostToolUseFailure, toolName: toolName }, {}).map((hook) => hook.command);

  it("launches the test recorder for the iOS run and for no other tool", () => {
    expect(launchedFor("mcp__plugin_muggle_muggle__muggle-local-execute-ios-run").join()).toContain("guardrail-record-tests.sh");
    for (const toolName of ["Bash", "mcp__plugin_muggle_muggle__muggle-local-execute-replay"]) {
      expect(launchedFor(toolName)).toEqual([]);
    }
  });
});
