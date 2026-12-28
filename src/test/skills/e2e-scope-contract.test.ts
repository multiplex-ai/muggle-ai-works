/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins where muggle-do decides which E2E cases run. Impact analysis (Stage 4)
 * scopes the impacted existing use cases and test cases and plans the new ones;
 * E2E acceptance (Stage 6) creates the planned cases and runs exactly that scope.
 * When Stage 6 re-listed the project and filtered by judgment, an acceptance
 * criterion with no existing test case went untested and nothing noticed.
 *
 * Prose is the implementation here. These assertions do NOT catch an agent that
 * reads the contract and ignores it; the agent-gate eval's muggle-do.e2e-scope
 * suite does.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, "../../../plugin/skills");
const DO_DIR = path.join(SKILLS_DIR, "do");

const read = (...segments: string[]): string => fs.readFileSync(path.join(...segments), "utf8");

const IMPACT_ANALYSIS = read(DO_DIR, "impact-analysis.md");
const E2E_ACCEPTANCE = read(DO_DIR, "e2e-acceptance.md");
const WAVE_E2E = read(DO_DIR, "wave-e2e.md");
const ADDRESS_REVIEWS = read(DO_DIR, "address-reviews.md");
const MUGGLE_DO = read(SKILLS_DIR, "muggle-do", "SKILL.md");
const CLEANUP = read(DO_DIR, "cleanup.md");

const SCOPE_LISTS = [
  "impactedUseCases",
  "impactedTestCases",
  "retiredUseCases",
  "retiredTestCases",
  "newUseCases",
  "newTestCases",
  "criteria",
];

const scopeSection = sectionBody(IMPACT_ANALYSIS, /^## Output state — e2eScope$/m);
const loadScopeStep = sectionBody(E2E_ACCEPTANCE, /^### Step 2:.*$/m);
const createCasesStep = sectionBody(E2E_ACCEPTANCE, /^### Step 3:.*$/m);
const chainStep = sectionBody(E2E_ACCEPTANCE, /^### Step 3\.5:.*$/m);
const routeStep = sectionBody(E2E_ACCEPTANCE, /^### Step 1\.7:.*$/m);
const addressReviewsE2e = sectionBody(ADDRESS_REVIEWS, /^#### 4e\..*$/m);
const definitionOfDone = sectionBody(MUGGLE_DO, /^### Definition of Done.*$/m);

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds every section under test", () => {
    for (const [name, body] of Object.entries({
      scopeSection: scopeSection,
      loadScopeStep: loadScopeStep,
      createCasesStep: createCasesStep,
      chainStep: chainStep,
      routeStep: routeStep,
      addressReviewsE2e: addressReviewsE2e,
      definitionOfDone: definitionOfDone,
    })) {
      expect(body.length, `section not found or empty: ${name}`).toBeGreaterThan(100);
    }
  });
});

describe("impact analysis scopes the E2E cases", () => {
  it("runs the scoping as a step of its job", () => {
    expect(IMPACT_ANALYSIS).toMatch(/^9\. \*\*Scope the E2E cases\*\*.*`e2eScope`/m);
  });

  it("emits every list of the scope shape", () => {
    for (const list of SCOPE_LISTS) expect(scopeSection).toMatch(new RegExp(String.raw`^\s+${list}:$`, "m"));
    expect(scopeSection).toMatch(/empty list is written empty, never omitted/);
  });

  it("scopes only cycles that run E2E, and says why otherwise", () => {
    expect(scopeSection).toMatch(/Scope only when this cycle runs E2E/);
    expect(scopeSection).toMatch(/`Validation` is `local-e2e`/);
    expect(scopeSection).toMatch(/`cycleSize` is `full`/);
    expect(scopeSection).toContain("e2eScope: not-scoped — <the condition that failed>");
  });

  it("maps every acceptance criterion to a test case, a deliverable check, or unobservable", () => {
    expect(scopeSection).toMatch(/coveredBy/);
    expect(scopeSection).toMatch(/verifiedBy/);
    expect(scopeSection).toMatch(/unobservable/);
    expect(scopeSection).toMatch(/criterion with none of the three is a scoping failure/);
  });

  it("retires a test case the change replaces or removes instead of replaying it", () => {
    expect(scopeSection).toMatch(/fails by design, so it is retired, never impacted/);
    expect(scopeSection).toMatch(/\*\*Replaced\*\*.*`replacedBy`/);
    expect(scopeSection).toMatch(/\*\*Removed\*\*.*`replacedBy: none`/);
  });

  it("retires a use case only when every test case under it goes too, because the delete cascades", () => {
    expect(scopeSection).toMatch(/every test case under it is retired/);
    expect(scopeSection).toMatch(/one surviving test case keeps the use case/);
  });

  it("defers every deletion until the PR merges", () => {
    expect(scopeSection).toMatch(/deleted after the PR merges \(\[`cleanup\.md`\]\(cleanup\.md\)\), never during the cycle/);
  });

  it("plans new cases under the atomic test case rule and creates nothing", () => {
    expect(scopeSection).toMatch(/\]\(\.\.\/_shared\/test-case-design\.md\)/);
    expect(scopeSection).toMatch(/plans new cases and creates nothing/);
  });

  it("records the scope where later stages read it", () => {
    expect(scopeSection).toMatch(/marker in `iterations\/<NNN>\.md`/);
  });

  it("scopes each resolved area as its own entry that carries the url it runs against", () => {
    expect(scopeSection).toMatch(/^ {2}- projectId: <id>\r?\n {4}url: <url>\r?$/m);
    expect(scopeSection).toMatch(/one entry per resolved `\(projectId, url\)`/);
    expect(scopeSection).toMatch(/\[`project-resolution\.md`\]\(\.\.\/_shared\/decisions\/project-resolution\.md\)/);
  });

  it("scopes no entry for an area that resolved no project", () => {
    expect(scopeSection).toMatch(/an area whose line reads `open:` has no project and gets no entry/);
  });
});

describe("E2E acceptance runs the scope it was handed", () => {
  it("orders load scope → create cases → prerequisites → run", () => {
    const offsets = [/^### Step 2:/m, /^### Step 3:/m, /^### Step 3\.5:/m, /^### Step 4:/m].map((heading) =>
      E2E_ACCEPTANCE.search(heading),
    );
    for (const offset of offsets) expect(offset).toBeGreaterThan(-1);
    expect([...offsets].sort((a, b) => a - b)).toEqual(offsets);
  });

  it("routes once per scope entry before loading the scope", () => {
    expect(E2E_ACCEPTANCE.search(/^### Step 1\.7:/m)).toBeLessThan(E2E_ACCEPTANCE.search(/^### Step 2:/m));
    expect(routeStep).toMatch(/once per `\(projectId, url\)` entry of `e2eScope`/);
    expect(routeStep).toMatch(/Never route by a path classification/);
    expect(routeStep).not.toMatch(/surface-a|surface-b|mixed/);
  });

  it("reads the scope from impact analysis rather than re-selecting", () => {
    expect(IMPACT_ANALYSIS).toMatch(/^## Output state — e2eScope$/m);
    expect(loadScopeStep).toMatch(/\]\(impact-analysis\.md#output-state--e2escope\)/);
    expect(loadScopeStep).toMatch(/Do not re-list the project or re-select by judgment/);
    expect(loadScopeStep).toMatch(/Never fall back to every case in the project/);
    expect(E2E_ACCEPTANCE).not.toMatch(/fetch all test cases/);
  });

  it("never drops a scoped case, and neither runs nor deletes a retired one", () => {
    expect(loadScopeStep).toMatch(/A scoped case is never dropped/);
    expect(loadScopeStep).toMatch(/\*\*Retired use cases and test cases\*\* are not run/);
    expect(loadScopeStep).toMatch(/Nothing is deleted here/);
    expect(E2E_ACCEPTANCE).not.toMatch(/muggle-remote-(test|use)-case-delete/);
  });

  it("creates the planned use cases, then generates and creates the test cases", () => {
    const tools = [
      "muggle-remote-use-case-create-from-prompts",
      "muggle-remote-test-case-generate-from-prompt",
      "muggle-remote-test-case-create",
    ].map((tool) => createCasesStep.indexOf(`\`${tool}\``));
    for (const offset of tools) expect(offset).toBeGreaterThan(-1);
    expect([...tools].sort((a, b) => a - b)).toEqual(tools);
    expect(createCasesStep).toMatch(/Accept the generator's decomposition as-is/);
  });

  it("resolves prerequisites for every case in scope, new ones included", () => {
    expect(chainStep).toMatch(/every test case in scope after Step 3/);
  });

  it("reports the scope it ran", () => {
    expect(E2E_ACCEPTANCE).toMatch(/\*\*Scope:\*\* \(from `e2eScope`, after Step 3\)/);
    expect(E2E_ACCEPTANCE).not.toMatch(/every relevant test case/);
  });
});

describe("post-merge cleanup deletes the retired cases", () => {
  const retireStep = CLEANUP.match(/^3\. \*\*Retire the cases.*$/m)?.[0] ?? "";

  it("runs on a merged PR only, before teardown", () => {
    expect(retireStep).toMatch(/\(`merged` only\)/);
    expect(retireStep).toMatch(/On `closed` nothing is deleted/);
    expect(CLEANUP.indexOf("**Retire the cases")).toBeLessThan(CLEANUP.indexOf("**Teardown (`merged` only).**"));
  });

  it("soft-deletes test cases, then use cases, from the newest recorded scope", () => {
    expect(retireStep).toMatch(/newest `e2eScope`/);
    expect(retireStep.indexOf("`muggle-remote-test-case-delete`")).toBeGreaterThan(-1);
    expect(retireStep.indexOf("`muggle-remote-use-case-delete`")).toBeGreaterThan(
      retireStep.indexOf("`muggle-remote-test-case-delete`"),
    );
  });

  it("re-checks a use case's test cases before the cascading delete", () => {
    expect(retireStep).toMatch(/`muggle-remote-test-case-list-by-use-case` that every test case under it is in the retired list/);
  });
});

describe("callers hand the scope through", () => {
  it("a wave runs the union of its members' scopes", () => {
    expect(WAVE_E2E).toMatch(/union of each member's `e2eScope`/);
  });

  it("an address-reviews full cycle runs the scope from its sizing step", () => {
    expect(addressReviewsE2e).toMatch(/`e2eScope` impact analysis emitted in 4c/);
  });

  it("the Definition of Done gates on the scope and a verdict for each scoped case", () => {
    expect(definitionOfDone).toMatch(/Stage 4's `e2eScope` recorded/);
    expect(definitionOfDone).toMatch(/`not-scoped` with the condition that failed/);
    expect(definitionOfDone).toMatch(/`runId` for every case in that scope/);
  });
});

describe("an owner step holds its case instead of failing it", () => {
  const OWNER_REQUESTS_LINK = "../_shared/decisions/owner-requests.md";
  const runStep = sectionBody(E2E_ACCEPTANCE, /^### Step 4:.*$/m);
  const resumeSection = sectionBody(E2E_ACCEPTANCE, /^#### Resuming on an owner-request answer$/m);

  it("raises the request, records the case INCONCLUSIVE, and runs the rest", () => {
    expect(runStep).toContain(OWNER_REQUESTS_LINK);
    expect(runStep).toContain("`--blocks owner-request`");
    expect(runStep).toContain("`INCONCLUSIVE` with reason `owner request <id>`");
    expect(runStep).toMatch(/run(?:s)? the remaining cases/);
    expect(chainStep).toContain("owner request");
  });

  it("one request per need: a re-run reuses the id only while its request is open", () => {
    expect(runStep).toMatch(/A Stage 7\.5 re-run or a whole-suite re-run that reaches the same need while its request is still open reuses the case's current id, which is the `-2` id once re-requested, and posts nothing new/);
    expect(runStep).toContain("](#resuming-on-an-owner-request-answer)");
  });

  it("a resume re-run that stops on the same step re-requests instead of reusing the answered id", () => {
    const rerunStep = resumeSection.match(/^2\. .*$/m)?.[0] ?? "";

    expect(rerunStep).toContain("returns to step 1 as Re-requested");
    expect(rerunStep).toContain("posting the re-request per the rule");
    expect(rerunStep).toContain("or as Stopped when its answered request was already the re-request");
    expect(rerunStep).toContain("never held under the answered id");
  });

  it("done re-runs only the cases the request held, through this file's steps", () => {
    expect(resumeSection).toContain(`](${OWNER_REQUESTS_LINK}#after-an-answer)`);
    expect(resumeSection).toContain("only the cases the request held");
    expect(resumeSection).toContain("run Step 0.5, then Steps 2 onward");
    expect(resumeSection).toContain("](open-prs/forward.md#stage-7--report-on-the-pr)");
    expect(resumeSection).toContain("[`e2e-repair.md`](e2e-repair.md)");
  });

  it("links the rule instead of restating its re-request or open-line text", () => {
    expect(resumeSection.length).toBeGreaterThan(0);
    expect(resumeSection).not.toContain("-2");
    expect(resumeSection).not.toContain("Open: owner request");
  });

  it("a re-request rewrites the held entry's reason so its answer is not stale", () => {
    const reRequested = resumeSection.match(/^ {3}- \*\*Re-requested\*\*.*$/m)?.[0] ?? "";

    expect(reRequested).toContain("rewrite the case's reason in the Stage 6 marker");
    expect(reRequested).toContain("`owner request <id>` with the re-request's id");
    expect(reRequested).toContain("so its answer matches");
  });

  it("skip becomes an area not tested, and a stopped request stays an inconclusive owner hold", () => {
    const skipped = resumeSection.match(/^ {3}- \*\*Skipped\*\*.*$/m)?.[0] ?? "";
    const stopped = resumeSection.match(/^ {3}- \*\*Stopped\*\*.*$/m)?.[0] ?? "";

    expect(skipped).toContain("leaves the report's `tests` and becomes a `skippedAreas` entry");
    expect(skipped).toContain('{ area: <case title>, ring: <ring>, reason: "owner skipped <id>" }');
    expect(skipped).toContain("**Areas not tested**");
    expect(skipped).toContain("Rewrite the marker reason to `owner skipped <id>`");
    expect(stopped).toContain("stays `inconclusive` with `repairHold` kind `owner-decision`");
    expect(stopped).toContain("`unblockedBy` set to the rule's `Open:` line");
    expect(stopped).toContain("Rewrite the marker reason to `owner open <id>`");
    expect(resumeSection).not.toContain("SKIPPED");
  });

  it("every outcome settles the walkthrough and respawns", () => {
    const settleStep = resumeSection.match(/^3\. .*$/m)?.[0] ?? "";

    expect(settleStep).toContain("whichever state the answer left them in");
    expect(settleStep).toContain("](open-prs/forward.md#stage-7--report-on-the-pr)");
    expect(resumeSection).toMatch(/^5\. As the last action, respawn the watcher/m);
    expect(resumeSection).not.toContain("skips the steps below");
  });
});
