import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import { REPAIR_HOLD_HEADING, SKIPPED_AREA_HEADING, STEP_LIST_ELISION_THRESHOLD, TEST_DETAILS_ANCHOR_PREFIX } from "../../../cli/pr-section/constants.js";
import { parseE2eResultMarker } from "../../../e2e-result/marker.js";
import {
  computeVerdict,
  renderOverview,
  renderTestDetails,
  renderBody,
  renderComment,
  resolveLatestRuns,
  type ILatestRun,
} from "../../../cli/pr-section/render.js";
import { E2eReportSchema, RepairHoldKindEnum, StepScreenshotDetailEnum, TestPlatformEnum, type E2eReport, type FailedTest, type InconclusiveTest, type PassedTest, type Step, type TestResult } from "../../../cli/pr-section/types.js";

const FIXTURES_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const PROJECT_ID = "p1";
const CHECKOUT_USE_CASE = "Checkout";
const OVERVIEW_ORDINAL = /\*\*\d+\.\*\*/g;
const TEST_HEADING = /^#### /gm;

/** Count the per-test blocks by their heading; steps are <details> too, so they cannot be counted by that tag. */
function testBlocks (markdown: string): number {
  return (markdown.match(TEST_HEADING) ?? []).length;
}

/** The ordinals in the per-test headings, in document order. */
function detailsOrdinals (markdown: string): number[] {
  return [...markdown.matchAll(/^#### \S+ (\d+)\. /gm)].map((m) => Number(m[1]));
}

/** Pull the rendered test ordinals out of a markdown chunk, in document order. */
function ordinalsFrom (markdown: string, pattern: RegExp): number[] {
  return (markdown.match(pattern) ?? []).map((token) => Number(token.replace(/[^0-9]/g, "")));
}

/** Wrap a single test as the collapsed-run entry renderTestDetails consumes. */
function latest (test: TestResult, attempts = 1): ILatestRun {
  return { test: test, attempts: attempts };
}

/** Build `count` sequential steps so elision boundaries can be exercised. */
function buildSteps (count: number): Step[] {
  return Array.from({ length: count }, (_, i) => ({
    stepIndex: i,
    action: `Action ${i + 1}`,
    screenshotUrl: `https://cdn/long-${i}.png`,
  }));
}

const passedWithDesc: PassedTest = {
  name: "User creates a new project with valid URL",
  description: "Verify that a logged-in user can create a new project by entering a valid project name and URL.",
  useCaseName: "Create a New Project",
  testCaseId: "tc-1",
  runId: "run-1",
  viewUrl: "https://www.muggle-ai.com/x/run-1",
  status: "passed",
  steps: [
    { stepIndex: 0, action: "Open dashboard", screenshotUrl: "https://cdn/1-0.png" },
    { stepIndex: 1, action: "Click New Project", screenshotUrl: "https://cdn/1-1.png" },
    { stepIndex: 2, action: "Submit", screenshotUrl: "https://cdn/1-2.png" },
  ],
};

const failedWithDesc: FailedTest = {
  name: "User receives error for invalid URL format",
  description: "Verify invalid URL shows an inline validation error.",
  useCaseName: "Create a New Project",
  testCaseId: "tc-2",
  runId: "run-2",
  viewUrl: "https://www.muggle-ai.com/x/run-2",
  status: "failed",
  failureStepIndex: 3,
  error: "Element not found: submit button",
  steps: [
    { stepIndex: 0, action: "Open dashboard", screenshotUrl: "https://cdn/2-0.png" },
    { stepIndex: 1, action: "Click New Project", screenshotUrl: "https://cdn/2-1.png" },
    { stepIndex: 2, action: "Enter invalid URL", screenshotUrl: "https://cdn/2-2.png" },
    { stepIndex: 3, action: "Click Submit", screenshotUrl: "https://cdn/2-3.png" },
  ],
};

const passedAuthGroup: PassedTest = {
  name: "Login with valid credentials",
  description: "Verify a returning user can log in with correct email and password.",
  useCaseName: "User Authentication",
  testCaseId: "tc-3",
  runId: "run-3",
  viewUrl: "https://www.muggle-ai.com/x/run-3",
  status: "passed",
  steps: [
    { stepIndex: 0, action: "Open /login", screenshotUrl: "https://cdn/3-0.png" },
    { stepIndex: 1, action: "Click Sign In", screenshotUrl: "https://cdn/3-1.png" },
  ],
};

const passedNoMeta: PassedTest = {
  name: "Logout flow",
  testCaseId: "tc-4",
  runId: "run-4",
  viewUrl: "https://www.muggle-ai.com/x/run-4",
  status: "passed",
  steps: [
    { stepIndex: 0, action: "Click user menu", screenshotUrl: "https://cdn/4-0.png" },
    { stepIndex: 1, action: "Click Logout", screenshotUrl: "https://cdn/4-1.png" },
  ],
};

const failedNoMeta: FailedTest = {
  name: "Checkout breaks",
  testCaseId: "tc-5",
  runId: "run-5",
  viewUrl: "https://www.muggle-ai.com/x/run-5",
  status: "failed",
  failureStepIndex: 1,
  error: "Timeout waiting for `button[data-id='confirm']`",
  steps: [
    { stepIndex: 0, action: "Add item", screenshotUrl: "https://cdn/5-0.png" },
    { stepIndex: 1, action: "Confirm", screenshotUrl: "https://cdn/5-1.png" },
  ],
};

const inconclusiveWithDesc: InconclusiveTest = {
  name: "Clear search input restores full list",
  description: "Verify clearing the search input restores all options.",
  useCaseName: "Filter Dropdowns",
  testCaseId: "tc-6",
  runId: "run-6",
  viewUrl: "https://www.muggle-ai.com/x/run-6",
  status: "inconclusive",
  reason: "No replayable script exists yet — needs first generation run.",
  steps: [],
};

const inconclusiveWithSteps: InconclusiveTest = {
  name: "Pre-checkout banner inconclusive",
  testCaseId: "tc-7",
  runId: "run-7",
  viewUrl: "https://www.muggle-ai.com/x/run-7",
  status: "inconclusive",
  reason: "Environment precondition unmet: cookie banner stale on this branch.",
  steps: [
    { stepIndex: 0, action: "Open cart", screenshotUrl: "https://cdn/7-0.png" },
    { stepIndex: 1, action: "Hit cookie banner", screenshotUrl: "https://cdn/7-1.png" },
  ],
};

// A failed run and its rerun carry the same testCaseId: the ordinary shape of a
// report assembled after a retry.
const rerunFirstAttempt: FailedTest = {
  name: "Checkout completes with a saved card",
  testCaseId: "tc-8",
  runId: "run-8a",
  viewUrl: "https://www.muggle-ai.com/x/run-8a",
  status: "failed",
  failureStepIndex: 2,
  error: "Timed out waiting for the confirmation banner",
  steps: [
    { stepIndex: 0, action: "Open cart", screenshotUrl: "https://cdn/8a-0.png" },
    { stepIndex: 1, action: "Pay", screenshotUrl: "https://cdn/8a-1.png" },
    { stepIndex: 2, action: "Await confirmation", screenshotUrl: "https://cdn/8a-2.png" },
  ],
};

const rerunSecondAttempt: PassedTest = {
  name: "Checkout completes with a saved card (rerun)",
  testCaseId: "tc-8",
  runId: "run-8b",
  viewUrl: "https://www.muggle-ai.com/x/run-8b",
  status: "passed",
  steps: [
    { stepIndex: 0, action: "Open cart", screenshotUrl: "https://cdn/8b-0.png" },
    { stepIndex: 1, action: "Pay", screenshotUrl: "https://cdn/8b-1.png" },
    { stepIndex: 2, action: "Await confirmation", screenshotUrl: "https://cdn/8b-2.png" },
  ],
};

const flatRerunReport: E2eReport = {
  projectId: PROJECT_ID,
  tests: [passedNoMeta, rerunFirstAttempt, rerunSecondAttempt, failedNoMeta],
};

const groupedRerunReport: E2eReport = {
  projectId: PROJECT_ID,
  tests: [
    passedWithDesc,
    { ...rerunFirstAttempt, useCaseName: CHECKOUT_USE_CASE },
    { ...rerunSecondAttempt, useCaseName: CHECKOUT_USE_CASE },
    passedAuthGroup,
  ],
};

const groupedReport: E2eReport = {
  projectId: PROJECT_ID,
  tests: [passedWithDesc, failedWithDesc, passedAuthGroup],
};

const mixedWithInconclusiveReport: E2eReport = {
  projectId: PROJECT_ID,
  tests: [passedWithDesc, passedAuthGroup, inconclusiveWithDesc],
};

const flatReport: E2eReport = {
  projectId: PROJECT_ID,
  tests: [passedNoMeta, failedNoMeta],
};

const allPassedWithDesc: E2eReport = {
  projectId: PROJECT_ID,
  tests: [passedWithDesc, passedAuthGroup],
};

const allPassedNoMeta: E2eReport = {
  projectId: PROJECT_ID,
  tests: [passedNoMeta],
};

const emptyReport: E2eReport = { projectId: PROJECT_ID, tests: [] };

describe("resolveLatestRuns", () => {
  it("keeps a single run untouched with an attempt count of one", () => {
    const resolved = resolveLatestRuns([passedNoMeta, failedNoMeta]);
    expect(resolved).toHaveLength(2);
    expect(resolved.map((e) => e.attempts)).toEqual([1, 1]);
    expect(resolved[0].test).toBe(passedNoMeta);
  });

  it("collapses a repeated testCaseId onto the last run and counts the attempts", () => {
    const resolved = resolveLatestRuns(flatRerunReport.tests);
    expect(resolved).toHaveLength(3);
    const checkout = resolved.find((e) => e.test.testCaseId === "tc-8")!;
    expect(checkout.test).toBe(rerunSecondAttempt);
    expect(checkout.attempts).toBe(2);
  });

  it("holds a collapsed entry at the position of its first run", () => {
    const resolved = resolveLatestRuns(flatRerunReport.tests);
    expect(resolved.map((e) => e.test.testCaseId)).toEqual(["tc-4", "tc-8", "tc-5"]);
  });

  it("returns an empty list for a report with no tests", () => {
    expect(resolveLatestRuns([])).toEqual([]);
  });
});

describe("computeVerdict", () => {
  it("returns 'none' for an empty report", () => {
    expect(computeVerdict({ projectId: PROJECT_ID, tests: [] })).toBe("none");
  });

  it("returns 'pass' when every test passed", () => {
    expect(computeVerdict({ projectId: PROJECT_ID, tests: [passedWithDesc, passedAuthGroup] })).toBe("pass");
  });

  it("returns 'fail' when any test failed (even with inconclusives)", () => {
    expect(
      computeVerdict({
        projectId: PROJECT_ID,
        tests: [passedWithDesc, failedWithDesc, inconclusiveWithDesc],
      }),
    ).toBe("fail");
  });

  it("returns 'inconclusive' when there are no failures but at least one inconclusive", () => {
    expect(computeVerdict(mixedWithInconclusiveReport)).toBe("inconclusive");
  });

  it("rules on the rerun, so a failure followed by a passing rerun does not fail the report", () => {
    expect(computeVerdict(groupedRerunReport)).toBe("pass");
  });
});

describe("renderOverview", () => {
  it("renders the summary heading, a one-line verdict headline, and a flat state-first list", () => {
    const md = renderOverview(flatReport);
    expect(md).toContain("## E2E Acceptance Results");
    expect(md).toContain("### Summary");
    expect(md).toContain("**❌ FAIL** — 2 tests ran · 1 passed / 1 failed / 0 inconclusive");
    expect(md).toContain("- ✅ **1.** Logout flow");
    expect(md).toContain("- ❌ **2.** Checkout breaks");
    // The old stacked verdict/counts/label paragraphs are gone.
    expect(md).not.toContain("**Verdict:");
    expect(md).not.toContain("**Tests run:**");
    // No nested use-case bullets.
    expect(md).not.toMatch(/^- \*\*[A-Za-z]/m);
  });

  it("groups tests by useCaseName with global numbering across groups", () => {
    const md = renderOverview(groupedReport);
    expect(md).toContain("**❌ FAIL** — 3 tests ran · 2 passed / 1 failed / 0 inconclusive");
    expect(md).toContain("<summary><b>Create a New Project</b>");
    expect(md).toContain("- ✅ **1.** User creates a new project with valid URL");
    expect(md).toContain("- ❌ **2.** User receives error for invalid URL format");
    expect(md).toContain("<summary><b>User Authentication</b>");
    expect(md).toContain("- ✅ **3.** Login with valid credentials");
  });

  // A failure must never sit behind a click, while an all-passed use case can fold away.
  it("opens a use case that has a failure and folds one that all passed, each labelled with its tally", () => {
    const md = renderOverview(groupedReport);
    expect(md).toContain("<details open><summary><b>Create a New Project</b> — ✅ 1 passed · ❌ 1 failed</summary>");
    expect(md).toContain("<details><summary><b>User Authentication</b> — ✅ 1 passed</summary>");
  });

  it("links every summary line to its test's details", () => {
    const md = renderOverview(groupedReport);
    expect(md).toContain("- ✅ **1.** User creates a new project with valid URL · [see details](#muggle-test-tc-1)");
  });

  it("renders an INCONCLUSIVE headline when no failures but any inconclusive test exists", () => {
    const md = renderOverview(mixedWithInconclusiveReport);
    expect(md).toContain("**⚠️ INCONCLUSIVE** — 3 tests ran · 2 passed / 0 failed / 1 inconclusive");
    expect(md).toContain("⚠️ **3.** Clear search input restores full list");
  });

  it("renders a PASS headline when all tests passed", () => {
    const md = renderOverview(allPassedWithDesc);
    expect(md).toContain("**✅ PASS** — 2 tests ran · 2 passed / 0 failed / 0 inconclusive");
  });

  it("counts a rerun test case once and marks how many runs it had", () => {
    const md = renderOverview(flatRerunReport);
    expect(md).toContain("**❌ FAIL** — 3 tests ran · 2 passed / 1 failed / 0 inconclusive");
    expect(md).toContain("- ✅ **2.** Checkout completes with a saved card (rerun) _(2 runs)_");
    // The earlier attempt is not listed as its own entry.
    expect(md).not.toContain("**3.** Checkout completes with a saved card");
  });

  it("uses the singular noun for a one-test report", () => {
    const md = renderOverview(allPassedNoMeta);
    expect(md).toContain("1 test ran ·");
  });

  it("handles an empty report with a friendly placeholder", () => {
    const md = renderOverview(emptyReport);
    expect(md).toContain("## E2E Acceptance Results");
    expect(md).toContain("### Summary");
    expect(md).toContain("**0 tests ran · 0 passed / 0 failed / 0 inconclusive**");
    expect(md).toContain("_No tests were executed._");
    // No verdict label on an empty report — there's nothing to rule on.
    expect(md).not.toContain("PASS");
    expect(md).not.toContain("FAIL");
  });
});

// Steps as a real action script yields them after assembly: the operation verb
// in `action`, the agent's readable explanation in `description`. The previous
// layout was written against fixtures whose `action` held readable text, which
// real reports never do — so these are taken from a recorded run.
const realSteps: Step[] = [
  { stepIndex: 0, action: "navigate", description: "Workflow started at url [http://localhost:3011/muggleTestV0/landing].", screenshotUrl: "https://cdn/real-0.png" },
  { stepIndex: 1, action: "click", description: "Click 'Accept all' button to dismiss the cookie consent dialog.", screenshotUrl: "https://cdn/real-1.png" },
  { stepIndex: 2, action: "click", description: "Click the 'How it works' link with element id [1] to navigate to the section.", screenshotUrl: "https://cdn/real-2.png" },
  { stepIndex: 3, action: "halt", description: "Verify that all header links navigate to existing sections.", screenshotUrl: "https://cdn/real-3.png" },
];

const passedRealSteps: PassedTest = {
  ...passedNoMeta,
  name: "Every header link scrolls to a section that exists",
  testCaseId: "tc-real",
  steps: realSteps,
};

// The #570 incident: an outage stopped the repair and the walkthrough only listed failures, so nobody reading the PR
// learned why nothing was being fixed.
describe("renderOverview: cases the repair loop left unrepaired", () => {
  const outageHold = {
    kind: RepairHoldKindEnum.TemporaryBlocker,
    bucket: "infra",
    rootCause: "every run was rejected by the Anthropic API usage limit",
    reason: "Anthropic usage limit outside the repo",
    unblockedBy: "limit resets 2026-11-16 09:00 UTC; repair resumes automatically",
  };
  const heldReport: E2eReport = {
    projectId: PROJECT_ID,
    tests: [
      passedNoMeta,
      { ...failedNoMeta, repairHold: outageHold },
      { ...inconclusiveWithDesc, repairHold: { ...outageHold, kind: RepairHoldKindEnum.OwnerDecision, bucket: "agent-course" } },
    ],
  };

  it("names each held case with its root cause, why it is not auto-fixed, and what unblocks it", () => {
    const md = renderOverview(heldReport);
    expect(md).toContain(REPAIR_HOLD_HEADING);
    expect(md).toContain(
      "- ⏸️ **Checkout breaks** — `infra`: every run was rejected by the Anthropic API usage limit · " +
        "not auto-fixed (temporary blocker): Anthropic usage limit outside the repo · " +
        "unblocks: limit resets 2026-11-16 09:00 UTC; repair resumes automatically",
    );
    expect(md).toContain("- ⏸️ **Clear search input restores full list** — `agent-course`:");
    expect(md).toContain("not auto-fixed (needs the owner's decision)");
  });

  it("places the section in the summary, after the cases needing attention", () => {
    const md = renderOverview(heldReport);
    expect(md.indexOf(REPAIR_HOLD_HEADING)).toBeGreaterThan(md.indexOf("**Needs attention**"));
  });

  it("omits the section when no case carries a hold", () => {
    expect(renderOverview(flatReport)).not.toContain(REPAIR_HOLD_HEADING);
  });

  it("parses a hold on failed and inconclusive cases", () => {
    expect(E2eReportSchema.parse(heldReport).tests.filter((test) => test.status !== "passed" && test.repairHold)).toHaveLength(2);
  });
});

describe("renderOverview: areas left untested while their project decision is open", () => {
  const partialReport: E2eReport = {
    projectId: PROJECT_ID,
    tests: [passedNoMeta],
    skippedAreas: [{ area: "admin", ring: "local", reason: "project decision pending: several projects fit" }],
  };

  it("lists each untested area with its ring and reason", () => {
    const md = renderOverview(partialReport);
    expect(md).toContain(SKIPPED_AREA_HEADING);
    expect(md).toContain("- ⏭️ `admin @ local` — project decision pending: several projects fit");
  });

  it("leaves the verdict and the result record to the tests that ran", () => {
    const withoutSkipped: E2eReport = { projectId: PROJECT_ID, tests: [passedNoMeta] };
    expect(computeVerdict(partialReport)).toEqual(computeVerdict(withoutSkipped));
    expect(parseE2eResultMarker(renderBody(partialReport, { inlineDetails: true })))
      .toEqual(parseE2eResultMarker(renderBody(withoutSkipped, { inlineDetails: true })));
  });

  it("lists the areas when no test ran", () => {
    expect(renderOverview({ ...partialReport, tests: [] })).toContain(SKIPPED_AREA_HEADING);
  });

  it("omits the section when every area ran", () => {
    expect(renderOverview(flatReport)).not.toContain(SKIPPED_AREA_HEADING);
  });

  it("parses the skipped areas", () => {
    expect(E2eReportSchema.parse(partialReport).skippedAreas).toHaveLength(1);
  });
});

describe("renderTestDetails", () => {
  it("titles the test with a heading that opens on the status glyph", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md.split("\n").find((line) => line.startsWith("#### "))).toBe("#### ✅ 1. User creates a new project with valid URL");
    expect(md).not.toContain("click to expand");
  });

  // GitHub lays a heading inside <summary> out inline-block, so a title longer
  // than one line drops below its disclosure triangle and strands it.
  it("keeps the title out of any collapsible", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md).not.toMatch(/<summary><h\d/);
  });

  it("states the test's description under the heading, not in it", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md.split("\n")[0]).not.toContain("Verify that a logged-in user");
    expect(md).toContain("_Verify that a logged-in user can create a new project");
  });

  // The verdict and where the run landed read without expanding anything; only the steps collapse.
  it("shows the result table and ending screen outside the collapsible and tucks the steps inside one", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    const collapsible = md.indexOf("<details><summary><kbd>Show ");
    const endingScreen = md.indexOf("**Ending screen**");
    expect(collapsible).toBeGreaterThan(md.indexOf("| **Result** |"));
    expect(md.indexOf("<summary>📷 1 · ")).toBeGreaterThan(collapsible);
    expect(md).toContain("</dd></dl>\n</details>\n\n**Ending screen**");
    expect(endingScreen).toBeGreaterThan(md.lastIndexOf("</details>"));
  });

  // A quote in the alt text closes the attribute early, and GitHub prints the
  // whole tag as text in place of the screenshot.
  it("escapes a quote in the test name where it becomes the image's alt text", () => {
    const md = renderTestDetails(latest({ ...passedWithDesc, name: 'Find the "What else" control' }), 1);
    expect(md).toContain('alt="Find the &quot;What else&quot; control"');
  });

  it("anchors the details where the summary's link lands", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md.split("\n")[0]).toBe(`<a name="muggle-test-${passedWithDesc.testCaseId}"></a>`);
  });

  it("indents what each collapsible reveals under its toggle", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md).toMatch(/<details><summary><kbd>Show [^<]+<\/kbd><\/summary>\n<dl><dd>\n/);
    expect(md).toMatch(/<summary>📷 1 · [^\n]+<\/summary>\n<dl><dd>\n/);
    expect(md).toContain("\n\n</dd></dl>\n</details>\n\n**Ending screen**");
  });

  it("shows a step's before and after side by side when the report has both", () => {
    const md = renderTestDetails(
      latest({
        ...passedWithDesc,
        steps: [{ stepIndex: 0, action: "click", screenshotUrl: "https://cdn/before.png", afterScreenshotUrl: "https://cdn/after.png" }],
      }),
      1,
    );
    expect(md).toContain("| Before | After |");
    expect(md).toContain('<img src="https://cdn/before.png" width="420" alt="Step 1 before">');
    expect(md).toContain('<img src="https://cdn/after.png" width="420" alt="Step 1 after">');
  });

  // GitHub links each image to its src, so the original URL is what a click opens full-size in a new tab.
  it("links every screenshot at its original URL, shrunk only by width", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    const sources = [...md.matchAll(/<img src="([^"]+)"/g)].map((match) => match[1]);
    expect(sources.length).toBeGreaterThan(0);
    for (const source of sources) {
      expect(source).toMatch(/^https:\/\/cdn\//);
    }
  });

  it("drops the description when it only repeats the test name", () => {
    const md = renderTestDetails(
      latest({ ...passedWithDesc, name: "The page closes by asking for the one action", description: "The page closes by asking for the one action." }),
      1,
    );
    expect(md).not.toContain("_The page closes");
  });

  // GitHub's disclosure triangle is small and only a hover says it opens, so the toggle is drawn as a key cap
  // that says what it reveals, and each step row leads with a camera.
  it("labels the evidence toggle as a button saying what it reveals", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md).toMatch(/<details><summary><kbd>Show \d+ steps? and screenshots<\/kbd><\/summary>/);
    expect(md).toMatch(/<summary>📷 1 · /);
  });

  it("shows a step-less test's ending screen with no collapsible", () => {
    const md = renderTestDetails(
      latest({ ...passedWithDesc, steps: [], endingScreenshotUrl: "https://cdn/end.png" }),
      1,
    );
    expect(md).toContain('<img src="https://cdn/end.png" width="720"');
    expect(md).not.toContain("<details>");
  });

  it("lays the result out as a labelled table", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md).toContain("| **Result** | ✅ Passed |\n|:--|:--|");
    expect(md).not.toContain("| | |");
    expect(md).toContain("| **Result** | ✅ Passed |");
    expect(md).not.toContain("| **Why** |");
  });

  it("gives a failure its step ordinal and its error as plain text", () => {
    const md = renderTestDetails(latest(failedWithDesc), 2);
    expect(md.split("\n").find((line) => line.startsWith("#### "))).toBe("#### ❌ 2. User receives error for invalid URL format");
    expect(md).toContain("| **Result** | ❌ Failed at step 4 |");
    expect(md).toContain("| **Why** | Element not found: submit button |");
  });

  it("gives an inconclusive run its reason", () => {
    const md = renderTestDetails(latest(inconclusiveWithDesc), 3);
    expect(md).toContain("| **Result** | ⚠️ Inconclusive |");
    expect(md).toContain("| **Why** | No replayable script exists yet — needs first generation run. |");
  });

  it("keeps a pipe or line break in the reason from breaking the table row", () => {
    const md = renderTestDetails(
      latest({ ...inconclusiveWithDesc, reason: "a | b\nsecond line" }),
      1,
    );
    expect(md).toContain("| **Why** | a \\| b second line |");
  });

  it("names the run's step count and where the link goes", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    const runRow = md.split("\n").find((l) => l.startsWith("| **Run** |"))!;
    expect(runRow).toContain("3 steps ·");
    expect(runRow).toContain("Open the full run on Muggle AI →");
    expect(runRow).toContain('href="https://www.muggle-ai.com/x/run-1"');
  });

  it("marks how many runs a collapsed test case had, and which one is shown", () => {
    const md = renderTestDetails(latest(rerunSecondAttempt, 2), 2);
    expect(md).toContain("| **Attempts** | 2 — showing the latest |");
  });

  it("omits the attempts row for a test case that ran once", () => {
    expect(renderTestDetails(latest(passedWithDesc), 1)).not.toContain("**Attempts**");
  });

  it("links to the run's own view URL, on whichever ring published it", () => {
    const stagingViewUrl =
      "https://staging.muggle-ai.com/muggleTestV0/dashboard/projects/p1/scripts?modal=script-details&testCaseId=tc-1&actionScriptId=as-1";
    const md = renderTestDetails(latest({ ...passedWithDesc, viewUrl: stagingViewUrl }), 1);
    expect(md).toContain(`href="${stagingViewUrl.replace(/&/g, "&amp;")}"`);
    expect(md).not.toContain("https://www.muggle-ai.com");
  });

  it("keeps a quote in the view URL from breaking out of the link", () => {
    const md = renderTestDetails(
      latest({ ...passedWithDesc, viewUrl: 'https://www.muggle-ai.com/x/run-1?q="x"' }),
      1,
    );
    expect(md).toContain('href="https://www.muggle-ai.com/x/run-1?q=&quot;x&quot;"');
  });

  it("opens the dashboard link in a new tab", () => {
    const md = renderTestDetails(latest(passedWithDesc), 1);
    expect(md).toContain('target="_blank"');
    expect(md).toContain('rel="noopener noreferrer"');
  });
});

describe("step collapsibles", () => {
  it("labels each step with the agent's explanation, not the operation verb", () => {
    const md = renderTestDetails(latest(passedRealSteps), 1);
    expect(md).toContain("<summary>📷 2 · Click 'Accept all' button to dismiss the cookie consent dialog.</summary>");
    expect(md).not.toMatch(/<summary>📷 \d+ · click<\/summary>/);
  });

  it("drops the internal element id the agent's explanation carries", () => {
    const md = renderTestDetails(latest(passedRealSteps), 1);
    expect(md).toContain("<summary>📷 3 · Click the 'How it works' link to navigate to the section.</summary>");
    expect(md).not.toContain("element id [");
  });

  // Recorded runs also write it as `#N`, which GitHub would autolink as an issue.
  it("drops the #-numbered form of the element id too", () => {
    const md = renderTestDetails(
      latest({ ...passedNoMeta, steps: [{ stepIndex: 0, action: "input", description: "Input email in the 'Email address' field with element id #0.", screenshotUrl: "https://cdn/x.png" }] }),
      1,
    );
    expect(md).toContain("<summary>📷 1 · Input email in the 'Email address' field.</summary>");
    expect(md).not.toContain("#0");
  });

  it("falls back to the operation verb for a step with no explanation", () => {
    const md = renderTestDetails(latest(passedNoMeta), 1);
    expect(md).toContain("<summary>📷 1 · Click user menu</summary>");
  });

  it("opens each step onto its own screenshot", () => {
    const md = renderTestDetails(latest(passedRealSteps), 1);
    const step = md.slice(md.indexOf("<summary>📷 2 · "), md.indexOf("<summary>📷 3 · "));
    expect(step).toContain('<img src="https://cdn/real-1.png" width="640"');
    expect(step).not.toContain("https://cdn/real-2.png");
  });

  it("escapes markup in an explanation so it cannot break the collapsible", () => {
    const md = renderTestDetails(
      latest({ ...passedNoMeta, steps: [{ stepIndex: 0, action: "click", description: "Click the <Submit> button", screenshotUrl: "https://cdn/x.png" }] }),
      1,
    );
    expect(md).toContain("<summary>📷 1 · Click the &lt;Submit&gt; button</summary>");
  });

  it("places the ending screenshot after the steps collapsible", () => {
    const md = renderTestDetails(latest(passedRealSteps), 1);
    expect(md).toContain("**Ending screen** — Final page after the test completed");
    expect(md.indexOf("**Ending screen**")).toBeGreaterThan(md.lastIndexOf("</details>"));
  });

  it("uses endingScreenshotUrl + endingScreenshotCaption when provided on the test", () => {
    const md = renderTestDetails(
      latest({ ...passedWithDesc, endingScreenshotUrl: "https://cdn/summary.png", endingScreenshotCaption: "Success. The goal is achieved." }),
      1,
    );
    expect(md).toContain("**Ending screen** — Success. The goal is achieved.");
    expect(md).toContain('<img src="https://cdn/summary.png" width="720"');
  });

  // GitHub strips `target` from an author's link and adds `target="_blank"` only to the link it wraps around a bare image.
  it("leaves the ending screenshot unwrapped so GitHub opens it in a new tab", () => {
    const md = renderTestDetails(
      latest({ ...passedWithDesc, endingScreenshotUrl: "https://cdn/summary.png" }),
      1,
    );
    expect(md).not.toContain('<a href="https://cdn/summary.png"');
  });

  it("captions an inconclusive run's last frame as cut short", () => {
    const md = renderTestDetails(latest(inconclusiveWithSteps), 4);
    expect(md).toContain("**Ending screen** — Last frame before run was cut short");
    expect(md).toContain('<img src="https://cdn/7-1.png" width="720"');
  });

  it("renders neither steps nor an ending screen for a run with no steps", () => {
    const md = renderTestDetails(latest(inconclusiveWithDesc), 3);
    expect(md).not.toContain("**Steps**");
    expect(md).not.toContain("**Ending screen**");
    expect(md).not.toContain("<kbd>Show");
    expect(md).toContain("| **Run** | 0 steps ·");
  });
});

describe("step list elision", () => {
  const withSteps = (count: number): ILatestRun => latest({ ...passedNoMeta, steps: buildSteps(count) });

  it("shows every step of a 20-step run", () => {
    const md = renderTestDetails(withSteps(20), 1);
    expect(md).toContain("<summary>📷 20 · Action 20</summary>");
    expect(md).not.toContain("more step");
  });

  it("elides one step past the limit, keeping 12 head and 8 tail steps", () => {
    const md = renderTestDetails(withSteps(21), 1);
    expect(md).toContain("<summary>📷 12 · Action 12</summary>");
    expect(md).not.toContain("<summary>📷 13 · ");
    expect(md).toContain("1 more step");
    expect(md).toContain("<summary>📷 14 · Action 14</summary>");
    expect(md).toContain("<summary>📷 21 · Action 21</summary>");
  });

  it("keeps a long run's tail numbered by true position and points to the full run", () => {
    const md = renderTestDetails(withSteps(50), 1);
    expect(md).toContain("<summary>📷 1 · Action 1</summary>");
    expect(md).toContain("30 more steps");
    expect(md).toContain("<summary>📷 43 · Action 43</summary>");
    expect(md).toContain("<summary>📷 50 · Action 50</summary>");
    const elision = md.split("\n").find((l) => l.includes("30 more steps"))!;
    expect(elision).toContain("Open the full run on Muggle AI →");
  });
});

describe("test details dividers", () => {
  it("rules a line between consecutive tests, and none after the last", () => {
    const comment = renderComment(groupedReport);
    const details = comment.slice(comment.indexOf("### Test details"));
    expect(details.match(/\n\n---\n\n/g) ?? []).toHaveLength(2);
    expect(details.trimEnd().endsWith("---")).toBe(false);
  });
});

describe("renderBody", () => {
  it("renders summary + details inline under their own headings", () => {
    const body = renderBody(groupedReport, { inlineDetails: true });
    expect(body).toContain("## E2E Acceptance Results");
    expect(body).toContain("### Summary");
    expect(body).toContain("### Test details");
    expect(body).toContain("<summary><b>Create a New Project</b>");
    expect(body).toContain("---");
    const detailsCount = testBlocks(body);
    expect(detailsCount).toBe(3);
  });

  it("renders summary + pointer line when inlineDetails=false", () => {
    const body = renderBody(groupedReport, { inlineDetails: false });
    expect(body).toContain("## E2E Acceptance Results");
    expect(body).toContain("---");
    expect(body).toContain("_Full per-test details in the comment below");
    expect(body).not.toContain("<kbd>Show");
    expect(body).not.toContain("### Test details");
  });

  it("renders every passed test as a details block (not just failures)", () => {
    const body = renderBody(allPassedWithDesc, { inlineDetails: true });
    const detailsCount = testBlocks(body);
    expect(detailsCount).toBe(2);
  });

  it("renders a flat numbered list when no test has a useCaseName", () => {
    const body = renderBody(allPassedNoMeta, { inlineDetails: true });
    expect(body).toContain("- ✅ **1.** Logout flow");
    expect(body).not.toMatch(/^- \*\*[A-Za-z]/m);
  });

  it("carries the result record the CI check reads, inline or spilled", () => {
    for (const inlineDetails of [true, false]) {
      const record = parseE2eResultMarker(renderBody(groupedReport, { inlineDetails: inlineDetails }));
      expect(record?.total).toBe(3);
      expect(record?.passed).toBe(2);
      expect(record?.unpassed.map((c) => c.testCaseId)).toEqual(["tc-2"]);
    }
  });

  it("lists failed and inconclusive cases under the headline, linked to their details", () => {
    const failing = renderBody(groupedReport, { inlineDetails: true });
    expect(failing).toContain("**Needs attention**");
    expect(failing).toContain("- ❌ **User receives error for invalid URL format** — failed at step");
    expect(failing).toContain(`[see details](#${TEST_DETAILS_ANCHOR_PREFIX}tc-2)`);
    const inconclusive = renderBody(mixedWithInconclusiveReport, { inlineDetails: true });
    expect(inconclusive).toContain("- ⚠️ **Clear search input restores full list** — inconclusive:");
  });

  it("omits the attention list when every case passed", () => {
    const body = renderBody(allPassedWithDesc, { inlineDetails: true });
    expect(body).not.toContain("**Needs attention**");
    expect(parseE2eResultMarker(body)?.unpassed).toEqual([]);
  });

  it("empty report: no details, no horizontal rule", () => {
    const body = renderBody(emptyReport, { inlineDetails: true });
    expect(body).toContain("**0 tests ran · 0 passed / 0 failed / 0 inconclusive**");
    expect(body).toContain("_No tests were executed._");
    expect(body).not.toContain("---");
    expect(body).not.toContain("<kbd>Show");
  });
});

describe("renderComment", () => {
  it("renders a comment with one <details> block per test (passed and failed)", () => {
    const comment = renderComment(groupedReport);
    expect(comment).toContain("## E2E acceptance evidence (overflow)");
    expect(comment).toContain("### Test details");
    const detailsCount = testBlocks(comment);
    expect(detailsCount).toBe(3);
  });

  it("returns empty string for an empty report", () => {
    expect(renderComment(emptyReport)).toBe("");
  });

  it("renders a comment even for an all-passed report (every test gets details)", () => {
    const comment = renderComment(allPassedWithDesc);
    expect(comment).toContain("## E2E acceptance evidence (overflow)");
    const detailsCount = testBlocks(comment);
    expect(detailsCount).toBe(2);
  });
});

describe("collapsing repeated runs of one test case", () => {
  it("emits one details block per test case, not one per run", () => {
    const body = renderBody(flatRerunReport, { inlineDetails: true });
    const detailsCount = testBlocks(body);
    expect(detailsCount).toBe(3);
    expect(body).toContain("| **Attempts** | 2 — showing the latest |");
  });

  it("numbers the collapsed entries consecutively in a flat list", () => {
    const md = renderOverview(flatRerunReport);
    expect(ordinalsFrom(md, OVERVIEW_ORDINAL)).toEqual([1, 2, 3]);
  });

  it("numbers the collapsed entries consecutively inside a use-case group", () => {
    const md = renderOverview(groupedRerunReport);
    expect(ordinalsFrom(md, OVERVIEW_ORDINAL)).toEqual([1, 2, 3]);
  });

  it("gives the summary the same ordinals as the details blocks", () => {
    const [overview, details] = renderBody(flatRerunReport, { inlineDetails: true }).split("\n### Test details\n");
    expect(detailsOrdinals(details)).toEqual([1, 2, 3]);
    expect(ordinalsFrom(overview, OVERVIEW_ORDINAL)).toEqual(detailsOrdinals(details));
  });

  it("shows the rerun's outcome, not the original attempt's", () => {
    const body = renderBody(flatRerunReport, { inlineDetails: true });
    expect(body).toContain("Checkout completes with a saved card (rerun)");
    expect(body).not.toContain("Timed out waiting for the confirmation banner");
  });
});

describe("short IDs", () => {
  const checkoutWithShortIds: PassedTest = {
    ...passedNoMeta,
    name: "Checkout",
    testCaseShortId: "TC-42",
    replayShortId: "R-2051",
  };

  /** Load a report fixture and the body today's renderer produces for it, which a report without short IDs must keep. */
  function loadFixtureWithExpectedBody (name: string): { report: E2eReport; expectedBody: string } {
    return {
      report: E2eReportSchema.parse(JSON.parse(readFileSync(join(FIXTURES_DIR, `${name}.json`), "utf-8"))),
      // A Windows checkout may rewrite the fixture's line endings; the renderer only ever emits LF.
      expectedBody: readFileSync(join(FIXTURES_DIR, `${name}.expected-body.md`), "utf-8").replace(/\r\n/g, "\n"),
    };
  }

  it("labels the summary line with the test case short ID", () => {
    const md = renderOverview({ projectId: PROJECT_ID, tests: [checkoutWithShortIds] });
    expect(md).toContain("- ✅ **1.** TC-42 · Checkout · [see details](#muggle-test-tc-4)");
  });

  it("labels the details heading with the test case short ID", () => {
    const md = renderTestDetails(latest(checkoutWithShortIds), 1);
    expect(md.split("\n").find((line) => line.startsWith("#### "))).toBe("#### ✅ 1. TC-42 · Checkout");
  });

  it("leads the run row with the replay short ID, still linking the run's own viewUrl", () => {
    const md = renderTestDetails(latest(checkoutWithShortIds), 1);
    expect(md).toContain(`| **Run** | R-2051 · 2 steps · <a href="${checkoutWithShortIds.viewUrl}"`);
  });

  it("keeps both short IDs through the report schema", () => {
    const parsed = E2eReportSchema.parse({ projectId: PROJECT_ID, tests: [checkoutWithShortIds] });
    expect(parsed.tests[0].testCaseShortId).toBe("TC-42");
    expect(parsed.tests[0].replayShortId).toBe("R-2051");
  });

  it("renders a report without short IDs byte-identical to the output before they existed", () => {
    for (const fixtureName of ["grouped-by-use-case", "one-failed"]) {
      const { report, expectedBody } = loadFixtureWithExpectedBody(fixtureName);
      expect(renderBody(report, { inlineDetails: true }), fixtureName).toBe(expectedBody);
    }
  });
});

describe("runSettings records", () => {
  const checkoutAtPhone: FailedTest = {
    ...failedNoMeta,
    name: "Checkout",
    testCaseId: "tc-9",
    runId: "run-9-phone",
    viewUrl: "https://www.muggle-ai.com/x/run-9-phone",
    runSettingsId: "rs-390",
    resolutionLabel: "390×844",
  };
  const checkoutAtDesktop: PassedTest = {
    ...passedNoMeta,
    name: "Checkout",
    testCaseId: "tc-9",
    runId: "run-9-desktop",
    viewUrl: "https://www.muggle-ai.com/x/run-9-desktop",
    runSettingsId: "rs-1920",
    resolutionLabel: "1920×1080",
  };
  const checkoutAtPhoneRerun: PassedTest = {
    ...passedNoMeta,
    name: "Checkout",
    testCaseId: "tc-9",
    runId: "run-9-phone-rerun",
    viewUrl: "https://www.muggle-ai.com/x/run-9-phone-rerun",
    runSettingsId: "rs-390",
    resolutionLabel: "390×844",
  };
  const twoResolutionsReport: E2eReport = {
    projectId: PROJECT_ID,
    tests: [checkoutAtPhone, checkoutAtDesktop, passedNoMeta],
  };

  /** Every in-page anchor a rendering declares, in document order. */
  function declaredAnchors (markdown: string): string[] {
    return [...markdown.matchAll(/<a name="([^"]+)"><\/a>/g)].map((m) => m[1]);
  }

  /** Every in-page anchor a rendering links to, in document order. */
  function linkedAnchors (markdown: string): string[] {
    return [...markdown.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
  }

  it("keeps two resolutions of one test case as two entries, each run once", () => {
    const resolved = resolveLatestRuns(twoResolutionsReport.tests);
    expect(resolved.map((e) => [e.test.runSettingsId, e.attempts])).toEqual([
      ["rs-390", 1],
      ["rs-1920", 1],
      [undefined, 1],
    ]);
  });

  it("collapses a rerun at the same record onto its latest run", () => {
    const resolved = resolveLatestRuns([checkoutAtPhone, checkoutAtDesktop, checkoutAtPhoneRerun]);
    expect(resolved).toHaveLength(2);
    expect(resolved[0].test).toBe(checkoutAtPhoneRerun);
    expect(resolved[0].attempts).toBe(2);
    expect(resolved[1].attempts).toBe(1);
  });

  it("counts and lists each resolution, labelled with its size, without an attempts row", () => {
    const body = renderBody(twoResolutionsReport, { inlineDetails: true });
    expect(body).toContain("**❌ FAIL** — 3 tests ran · 2 passed / 1 failed / 0 inconclusive");
    expect(body).toContain("- ❌ **1.** Checkout (390×844) · [see details](#muggle-test-tc-9-rs-390)");
    expect(body).toContain("- ✅ **2.** Checkout (1920×1080) · [see details](#muggle-test-tc-9-rs-1920)");
    expect(body).toContain("#### ❌ 1. Checkout (390×844)");
    expect(body).toContain("#### ✅ 2. Checkout (1920×1080)");
    expect(body).not.toContain("**Attempts**");
    expect(testBlocks(body)).toBe(3);
  });

  it("gives every entry a unique anchor that its summary and attention links resolve to", () => {
    const body = renderBody(twoResolutionsReport, { inlineDetails: true });
    const anchors = declaredAnchors(body);
    expect(anchors).toEqual(["muggle-test-tc-9-rs-390", "muggle-test-tc-9-rs-1920", "muggle-test-tc-4"]);
    expect(new Set(anchors).size).toBe(anchors.length);
    for (const linked of linkedAnchors(body)) {
      expect(anchors).toContain(linked);
    }
  });

  it("names the failing resolution under Needs attention and in the result record", () => {
    const body = renderBody(twoResolutionsReport, { inlineDetails: false });
    expect(body).toContain("- ❌ **Checkout (390×844)** — failed at step");
    expect(body).toContain(`[see details](#${TEST_DETAILS_ANCHOR_PREFIX}tc-9-rs-390)`);
    const record = parseE2eResultMarker(body);
    expect(record?.total).toBe(3);
    expect(record?.unpassed.map((c) => [c.testCaseId, c.runSettingsId, c.resolutionLabel])).toEqual([
      ["tc-9", "rs-390", "390×844"],
    ]);
  });

  it("keeps the test-case-only key and anchor for an entry that names no record", () => {
    const resolved = resolveLatestRuns(flatRerunReport.tests);
    expect(resolved.find((e) => e.test.testCaseId === "tc-8")?.attempts).toBe(2);
    const body = renderBody(flatRerunReport, { inlineDetails: true });
    expect(declaredAnchors(body)).toEqual(["muggle-test-tc-4", "muggle-test-tc-8", "muggle-test-tc-5"]);
    expect(parseE2eResultMarker(body)?.unpassed[0]).not.toHaveProperty("runSettingsId");
  });

  it("keeps the record and its label through the report schema", () => {
    const parsed = E2eReportSchema.parse(twoResolutionsReport);
    expect(parsed.tests.map((t) => [t.runSettingsId, t.resolutionLabel])).toEqual([
      ["rs-390", "390×844"],
      ["rs-1920", "1920×1080"],
      [undefined, undefined],
    ]);
  });
});

describe("run summary row", () => {
  const summaryReport = E2eReportSchema.parse(JSON.parse(readFileSync(join(FIXTURES_DIR, "run-summary.json"), "utf-8")));
  const [passedWithSummary, failedWithSummary, inconclusiveWithoutSummary] = summaryReport.tests;

  it("renders the summary fixture byte-identical to its reviewed body", () => {
    const expectedBody = readFileSync(join(FIXTURES_DIR, "run-summary.expected-body.md"), "utf-8").replace(/\r\n/g, "\n");
    expect(renderBody(summaryReport, { inlineDetails: true })).toBe(expectedBody);
  });

  it("closes a passed run's steps with its headline, verdict status, verdict text and ending screenshot", () => {
    const md = renderTestDetails(latest(passedWithSummary), 1);
    const summaryAt = md.indexOf("<summary>🏁 Summary · ✅ Success — Order placed and the confirmation page shows the order total</summary>");
    expect(summaryAt).toBeGreaterThan(md.indexOf("📷 2 · Click 'Pay now'"));
    expect(md).toContain("**Verdict:** PASS - the order confirmation rendered with the charged total.");
    expect(md).toContain("**Blocking issues:** None");
    expect(md).toContain('<img src="https://cdn.example/checkout-summary.png" width="640" alt="Run summary">');
  });

  it("shows a failed run's bug verdict and blocking issues in the summary row", () => {
    const md = renderTestDetails(latest(failedWithSummary), 2);
    expect(md).toContain("<summary>🏁 Summary · ❌ Bug detected — Expired card was charged instead of rejected</summary>");
    expect(md).toContain("**Blocking issues:** Payment form submits an expired card; no validation error is shown.");
    expect(md).toContain("| **Why** | The order was accepted although the card is expired. |");
  });

  it("says so when the run recorded no summary step, on a line of its own", () => {
    const md = renderTestDetails(latest(inconclusiveWithoutSummary), 3);
    expect(md).toContain("</details>\n\n⚠️ **No summary step** — the run ended before it summarized its result");
  });

  it("keeps the summary row after the elided tail of a long run", () => {
    const stepCount = STEP_LIST_ELISION_THRESHOLD + 5;
    const md = renderTestDetails(latest({ ...passedWithSummary, steps: buildSteps(stepCount) }), 1);
    expect(md.indexOf("🏁 Summary")).toBeGreaterThan(md.indexOf(`📷 ${stepCount} · `));
  });

  it("renders the summary row for a run that recorded no browser steps", () => {
    const md = renderTestDetails(latest({ ...failedWithSummary, steps: [] }), 1);
    expect(md).toContain("<kbd>Show the run summary</kbd>");
    expect(md).toContain("🏁 Summary · ❌ Bug detected");
  });

  it("lists the summary as text with its verdict lines when screenshots are trimmed away", () => {
    const md = renderTestDetails(latest(failedWithSummary), 1, StepScreenshotDetailEnum.None);
    expect(md).toContain("- 🏁 Summary · ❌ Bug detected — Expired card was charged instead of rejected\n  - **Verdict:** FAIL - the app accepted an expired card.");
    expect(md).not.toContain('alt="Run summary"');
  });

  it("uses the summary screenshot as the ending screen when no explicit one is given", () => {
    const md = renderTestDetails(latest(failedWithSummary), 1);
    expect(md).toContain('<img src="https://cdn.example/expired-summary.png" width="720"');
  });

  it("adds no summary row to a report that predates the field", () => {
    const legacyTest: TestResult = { ...passedWithSummary, runSummary: undefined };
    const md = renderTestDetails(latest(legacyTest), 1);
    expect(md).not.toContain("🏁");
    expect(md).not.toContain("No summary step");
  });
});

describe("issue references in free text", () => {
  const referencingFailure: FailedTest = {
    ...failedNoMeta,
    name: "Checkout #12",
    description: "Covers order #3 totals.",
    useCaseName: "Cart #4",
    viewUrl: "https://www.muggle-ai.com/x/run-5#12",
    error: "Expected #5 to be visible",
    steps: [{ stepIndex: 0, action: "click", description: "Click [Reject all] #106 on the cookie banner", screenshotUrl: "https://cdn/x.png" }],
    runSummary: {
      isRecorded: true,
      headline: "Banner #106 dismissed",
      verdict: "Matches GH-7 expectations.",
      blockingIssues: "Order #1234 missing.",
    },
  };

  it("keeps a step's bare element ref readable without GitHub linking it", () => {
    const md = renderTestDetails(latest(referencingFailure), 1);
    expect(md).toContain("<summary>📷 1 · Click [Reject all] #&#8288;106 on the cookie banner</summary>");
  });

  it("leaves no linkable reference in any free-text field of the body", () => {
    const body = renderBody({ projectId: PROJECT_ID, tests: [referencingFailure] }, { inlineDetails: true });
    // Hidden state markers, link targets and attributes are not rendered text, so GitHub never autolinks them.
    const visibleText = body.replace(/<!-- muggle-[\s\S]*?-->/g, "").replace(/(?:href|src|name|alt)="[^"]*"|\]\([^)]*\)/g, "");
    expect(visibleText).not.toMatch(/(?:(?<!&)#|\bGH-)\d/i);
    expect(body).toContain("GH-&#8288;7");
    expect(body).toContain("| **Why** | Expected #&#8288;5 to be visible |");
  });

  it("leaves a #-fragment in the run link untouched", () => {
    const md = renderTestDetails(latest(referencingFailure), 1);
    expect(md).toContain('href="https://www.muggle-ai.com/x/run-5#12"');
  });
});

describe("iOS runs", () => {
  const iosReport = E2eReportSchema.parse(JSON.parse(readFileSync(join(FIXTURES_DIR, "ios-run.json"), "utf-8")));
  const [publishedIosRun, unpublishedIosRun] = iosReport.tests;

  it("renders NTC1 like a web run: 4 numbered steps with screenshots, no platform word, and its own run page", () => {
    const md = renderTestDetails(latest(publishedIosRun), 1);
    expect(md).toContain("| **Run** | 4 steps · <a href=\"https://staging.muggle-ai.com/");
    expect(md).not.toContain("browser");
    expect(md).toContain("📷 1 · First tap on the Tap Me button; counter currently reads 0.</summary>");
    expect(md).toContain('<img src="https://cdn.example/ntc1-1.jpg" width="640" alt="Step 1 after">');
    expect(md).toContain('<img src="https://cdn.example/ntc1-1.jpg" width="420" alt="Step 2 before">');
    expect(md).toContain("📷 4 · The counter now reads 'Taps: 3' after three taps, confirming the goal.");
  });

  it("shows an unpublished run's steps as text and why it has no run page, linking nowhere", () => {
    const md = renderTestDetails(latest(unpublishedIosRun), 2);
    expect(md).toContain("| **Run** | 1 step · Run page unavailable: publishing is off for local runs |");
    expect(md).toContain("- 1 · Tap Crash Now to trigger the crash.");
    expect(md).not.toContain("<a href=");
    expect(md).not.toContain("<img");
  });

  it("keeps the platform and target through the report schema", () => {
    expect(publishedIosRun.platform).toBe("ios");
    expect(publishedIosRun.target).toEqual({ artifactDigest: expect.any(String), deviceType: "iPhone-16" });
  });

  it("renders a web run the same whether or not it names its platform", () => {
    const namedWebRun: PassedTest = { ...passedNoMeta, platform: TestPlatformEnum.Web, target: { url: "https://shop.example" } };
    expect(renderTestDetails(latest(namedWebRun), 1)).toBe(renderTestDetails(latest(passedNoMeta), 1));
  });

  it("refuses an entry with neither a run page nor a reason it has none", () => {
    const entryWithoutPage = { ...unpublishedIosRun, runPageUnavailableReason: undefined };
    expect(() => E2eReportSchema.parse({ projectId: PROJECT_ID, tests: [entryWithoutPage] })).toThrow();
  });

  it("refuses a web step without a screenshot, whose run always stores one", () => {
    const webTestWithoutShot = { ...passedNoMeta, steps: [{ stepIndex: 0, action: "click" }] };
    expect(() => E2eReportSchema.parse({ projectId: PROJECT_ID, tests: [webTestWithoutShot] })).toThrow();
  });

  it("records an unpublished run in the result marker without a run link", () => {
    const record = parseE2eResultMarker(renderBody(iosReport, { inlineDetails: true }));
    expect(record?.unpassed).toEqual([expect.not.objectContaining({ viewUrl: expect.anything() })]);
    expect(record?.unpassed[0].testCaseId).toBe("tc-ntc3");
  });

  it("renders the iOS fixture byte-identical to its reviewed body", () => {
    const expectedBody = readFileSync(join(FIXTURES_DIR, "ios-run.expected-body.md"), "utf-8").replace(/\r\n/g, "\n");
    expect(renderBody(iosReport, { inlineDetails: true })).toBe(expectedBody);
  });
});
