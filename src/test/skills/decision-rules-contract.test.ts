/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins the shared decision files under `plugin/skills/_shared/decisions/`. Every
 * decision file carries the same four headings in order, and the project-resolution
 * rule names the tools, the URL-match rule, the unattended ruling and the routing
 * note format that skills rely on when they link it instead of restating it.
 *
 * Prose is the implementation here. These assertions do NOT catch an agent that
 * reads the rule and ignores it; the agent-gate eval does.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { WALLET_SPEND_TOOL_NAMES } from "../../../packages/mcps/src/test/helpers/wallet-spend-tool-constants.js";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, "../../../plugin/skills");
const DECISIONS_DIR = path.join(SKILLS_DIR, "_shared/decisions");

const DECISION_HEADINGS = ["## Rule", "## Evidence", "## Ask when", "## After an answer"];

const URL_MATCH_SENTENCE =
  "Two URLs match when they differ only in the letter case of scheme or host, an explicit default port (`:443`, `:80`), a trailing slash, or a `#fragment`. A different subdomain, path or query is a different address.";

const INTERACTIVE_PROJECT_SKILLS = [
  "muggle-test",
  "muggle-test-feature-local",
  "muggle-test-import",
  "muggle-test-regenerate-missing",
  "muggle-project-create",
  "muggle-prd-import",
  "muggle-browser-task",
];

const PROJECT_RESOLUTION_LINK = "../_shared/decisions/project-resolution.md";

const UNATTENDED_STOP_SKILLS = [
  "muggle-test",
  "muggle-test-feature-local",
  "muggle-test-import",
  "muggle-test-regenerate-missing",
  "muggle-browser-task",
  "muggle-prd-import",
];

const UNATTENDED_STOP_PREFIX = "Open: a Muggle project for ";

const REMOVED_PROJECT_WORDING = [
  "do NOT auto-select based on repo name or URL matching",
  "never infer from cwd, repo name, or URL guesses",
  "(do not infer)",
  "never auto-select from repo name, branch, or URL heuristics",
  "case-insensitive substring match",
];

const PROJECTS_STATE_FIELD = "Muggle Test projects:";

const PROJECT_RESOLUTION_STATE_LINE =
  "  - <area|uncovered> @ <ring> → <name> (<uuid>) [<url>] — <evidence>";

const PROJECT_OPEN_STATE_LINE = "  - <area|uncovered> @ <ring> → open: <reason>";

const SINGLE_PROJECT_STATE_FIELD = "Muggle Test project: <name> (<uuid>)";

const MUGGLE_DO_PROJECT_FILES = [
  "do/pre-flight.md",
  "do/impact-analysis.md",
  "do/e2e-acceptance.md",
  "muggle-pr-followup/bootstrap.md",
  "_shared/resolve-e2e-validation-context.md",
];

const PROJECT_STATE_READER_FILES = [
  "do/pre-flight.md",
  "do/impact-analysis.md",
  "_shared/resolve-e2e-validation-context.md",
  "muggle-pr-followup/state-schemas.md",
];

const HOLD_GOVERNS_STEP_3_6_CLAUSE =
  "Under the Step 3.5 hold, every exit below that names Step 4 ends instead as the hold's deferral (Step 7 transient idle); Steps 4–6 do not run.";

const STEP_FOUR_EXIT_PATTERN = /(?:→|go on to|goes on to|falls? through to|continue (?:to|with)|proceed to) Step 4\b/g;

// A Windows checkout holds CRLF, and the lookups below match on line boundaries.
const read = (fileName: string): string =>
  fs.readFileSync(path.join(DECISIONS_DIR, fileName), "utf8").replace(/\r\n/g, "\n");

const readSkill = (skillName: string): string =>
  fs.readFileSync(path.join(SKILLS_DIR, skillName, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");

const readSkillFile = (relativePath: string): string =>
  fs.readFileSync(path.join(SKILLS_DIR, relativePath), "utf8").replace(/\r\n/g, "\n");

const decisionFileNames = (): string[] =>
  fs.readdirSync(DECISIONS_DIR).filter((fileName) => fileName.endsWith(".md") && fileName !== "README.md");

describe("decision files", () => {
  it("ships a README and at least the project-resolution rule", () => {
    expect(fs.existsSync(path.join(DECISIONS_DIR, "README.md"))).toBe(true);
    expect(decisionFileNames()).toContain("project-resolution.md");
  });

  it("carries the four headings in order", () => {
    for (const fileName of decisionFileNames()) {
      const headingLines = read(fileName)
        .split("\n")
        .filter((line) => DECISION_HEADINGS.includes(line.trimEnd()))
        .map((line) => line.trimEnd());

      expect(headingLines, fileName).toEqual(DECISION_HEADINGS);
    }
  });
});

describe("project-resolution decision", () => {
  const rule = (): string => read("project-resolution.md");

  it("lists every project through the paged tool", () => {
    expect(rule()).toContain("muggle-remote-project-list");
    expect(rule()).toContain("hasMore");
  });

  it("compares URLs by the one shared URL-match rule", () => {
    expect(rule()).toContain(URL_MATCH_SENTENCE);
  });

  it("never creates a project unasked in an unattended run, but honours the owner's create answer", () => {
    expect(rule()).toContain("MUGGLE_UNATTENDED");
    expect(rule()).toContain("never create a project unasked");
    expect(rule()).toContain("the owner's own \"create a new project\" answer may create one in any run");
    expect(rule()).toContain("Any question this rule asks may offer \"create a new project\"");
  });

  it("resolves an area with no ring entries at local and asks only when several rings are unstated", () => {
    const ruleSection = sectionBody(rule(), /^## Rule$/m);

    expect(ruleSection).toContain("an area with no ring entries (no routing note, or an area without `rings`) resolves at `local`");
    expect(ruleSection).toContain("Only an area with several rings and none stated is a question");
  });

  it("lets the ring pick only the project while the run drives the local address", () => {
    const ruleSection = sectionBody(rule(), /^## Rule$/m);

    expect(ruleSection).toContain("the ring decides which project holds the tests, not where the run goes");
    expect(ruleSection).toContain("A run drives the area's local address in every ring.");
  });

  it("records an answered uncovered area as a named area with directory paths", () => {
    const afterAnswer = sectionBody(rule(), /^## After an answer$/m);

    expect(afterAnswer).toContain("muggle-do's `uncovered`) is written as a named area");
    expect(afterAnswer).toContain("whose `paths` are its files' directories as `<dir>/**` globs");
  });

  it("lets a skill whose project holds only its task create one when none fits", () => {
    expect(rule()).toContain("A skill whose project holds only its own task, not tests (`muggle-browser-task`), creates one when none fits");
  });

  it("reads and writes the routing note with its documented shape", () => {
    expect(rule()).toContain(".muggle-ai/routing.json");
    expect(rule()).toMatch(/"version":\s*1/);
    expect(rule()).toMatch(/"areas":\s*\[/);
    expect(rule()).toMatch(/"rings":/);
    expect(rule()).toMatch(/"projectId":/);
  });

  it("names the default by situation and takes none for an unattended run with no PR", () => {
    const askWhen = rule().slice(rule().indexOf("## Ask when"), rule().indexOf("## After an answer"));

    expect(askWhen).toMatch(/Attended: the top candidate/);
    expect(askWhen).toMatch(/Unattended, in a muggle-do cycle that owns a PR: the top candidate/);
    expect(askWhen).toMatch(/Unattended, with no PR to carry the question: no default is taken/);
    expect(askWhen).toContain("`Open:` line naming the candidates");
  });

  it("scopes the question path to the situations that have a default", () => {
    const askWhen = rule().slice(rule().indexOf("## Ask when"), rule().indexOf("## After an answer"));

    expect(askWhen).toContain("Where a default exists (attended, or a muggle-do cycle that owns a PR), ask through the existing question path");
    expect(askWhen).not.toContain("today's path");
  });

  it("decides by evidence, not by a semantic match", () => {
    expect(rule()).not.toContain("semantic match");
  });
});

describe("interactive skills resolve projects by the shared rule", () => {
  it.each(INTERACTIVE_PROJECT_SKILLS)("%s links the project-resolution rule", (skillName) => {
    expect(readSkill(skillName)).toContain(`](${PROJECT_RESOLUTION_LINK})`);
  });

  it.each(INTERACTIVE_PROJECT_SKILLS)("%s no longer carries the removed project wording", (skillName) => {
    const skill = readSkill(skillName);

    for (const removedWording of REMOVED_PROJECT_WORDING) {
      expect(skill, removedWording).not.toContain(removedWording);
    }
  });

  it("states the URL-match sentence only in the rule", () => {
    const skillNames = fs
      .readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(SKILLS_DIR, entry.name, "SKILL.md")))
      .map((entry) => entry.name);

    expect(skillNames.filter((skillName) => readSkill(skillName).includes(URL_MATCH_SENTENCE))).toEqual([]);
    expect(read("project-resolution.md")).toContain(URL_MATCH_SENTENCE);
  });

  it.each(UNATTENDED_STOP_SKILLS)("%s stops an unattended run with an Open line naming the candidates", (skillName) => {
    const skill = readSkill(skillName);

    expect(skill).toContain(UNATTENDED_STOP_PREFIX);
    expect(skill).toContain("candidates <name (id)>");
    expect(skill).toMatch(/unattended run,? (?:with no PR to carry the question|.*no PR to carry the question,)/);
    expect(skill).toContain("Inside a muggle-do cycle that owns a PR, the rule's default applies.");
  });

  it("keeps the autoSelectProject gate as the switch between picker and silent rule", () => {
    for (const skillName of ["muggle-test", "muggle-test-feature-local", "muggle-test-import", "muggle-test-regenerate-missing"]) {
      const skill = readSkill(skillName);

      expect(skill, skillName).toContain("Gate `autoSelectProject`");
      expect(skill, skillName).toMatch(/`ask` → project list picker with the resolved project first/);
    }
  });
});

describe("project creation and picker wording", () => {
  it("muggle-browser-task creates a project when none fits and asks only among several", () => {
    const browserTask = sectionBody(readSkill("muggle-browser-task"), /^## Step 2 .*$/m);

    expect(browserTask).toContain("**If several fit:**");
    expect(browserTask).toContain("**If none fits:** create it, in any run");
  });

  it("scopes the explicit-selection wording to the picker path", () => {
    expect(readSkill("muggle-test")).not.toContain("Store the `projectId` only after user confirms");
    expect(readSkill("muggle-test-regenerate-missing")).not.toContain("only after the user confirms");
    expect(readSkill("muggle-test-regenerate-missing")).toContain("3. When a picker is shown, wait for explicit selection.");
  });
});

describe("muggle-do resolves projects per area", () => {
  it.each(MUGGLE_DO_PROJECT_FILES)("%s links the project-resolution rule and the link resolves", (relativePath) => {
    const linkTargets = [...readSkillFile(relativePath).matchAll(/\]\(([^)#]*project-resolution\.md)\)/g)].map(
      (match) => match[1],
    );

    expect(linkTargets.length, relativePath).toBeGreaterThan(0);
    for (const linkTarget of linkTargets) {
      const resolvedTarget = path.resolve(path.dirname(path.join(SKILLS_DIR, relativePath)), linkTarget);

      expect(resolvedTarget, relativePath).toBe(path.join(DECISIONS_DIR, "project-resolution.md"));
      expect(fs.existsSync(resolvedTarget), relativePath).toBe(true);
    }
  });

  it("pre-flight records candidates instead of ranking by semantic match", () => {
    const preFlight = readSkillFile("do/pre-flight.md");

    expect(preFlight).not.toContain("rank by semantic match");
    expect(preFlight).not.toContain("None → default to creating one");
    expect(preFlight).toContain("Impact analysis resolves each area against the real diff");
    expect(preFlight).toContain("Pre-flight creates no project");
    expect(preFlight).not.toMatch(/provisional default is a new project/);
  });

  it("impact analysis resolves per area and drops the surface classification", () => {
    const impactAnalysis = readSkillFile("do/impact-analysis.md");

    expect(impactAnalysis).not.toContain("surface-a");
    expect(impactAnalysis).not.toContain("surface-b");
    expect(impactAnalysis).not.toContain("mixed");
    expect(impactAnalysis).toContain("pathClassification: <areas | none>");
    expect(impactAnalysis).toMatch(/^pathClassification: none$/m);
    expect(impactAnalysis).toContain("Muggle Test projects:");
    expect(impactAnalysis).toMatch(/Resolve each area the real diff touches/);
  });

  it.each(PROJECT_STATE_READER_FILES)("%s uses the per-area projects field in state.md", (relativePath) => {
    const doc = readSkillFile(relativePath);

    expect(doc, relativePath).toContain(PROJECTS_STATE_FIELD);
    expect(doc, relativePath).not.toContain(SINGLE_PROJECT_STATE_FIELD);
  });

  it("impact analysis writes both line shapes of the per-area field", () => {
    const impactAnalysis = readSkillFile("do/impact-analysis.md");

    expect(impactAnalysis).toContain(PROJECT_RESOLUTION_STATE_LINE);
    expect(impactAnalysis).toContain(PROJECT_OPEN_STATE_LINE);
  });

  it("pre-flight points at the rule's ring source and records the ring or an open form", () => {
    const preFlight = readSkillFile("do/pre-flight.md");

    expect(preFlight).toContain("](../_shared/decisions/project-resolution.md#rule)");
    expect(preFlight).toContain("`MUGGLE_RING` (`echo $MUGGLE_RING`)");
    expect(preFlight).toContain("`- Ring: open — <rings found>`");
    expect(preFlight).toContain("`- Ring: local (no ring entries)`");
    expect(preFlight).toMatch(/^- Ring: <ring> \(<source>\) \| open — <rings found>$/m);
    expect(preFlight).not.toMatch(/else the ring the ticket names/);
  });

  it("impact analysis uses the recorded ring and resolves it per area when missing or open", () => {
    const impactAnalysis = readSkillFile("do/impact-analysis.md");

    expect(impactAnalysis).toContain("use the `Ring:` pre-flight recorded");
    expect(impactAnalysis).toContain("when it is missing or `open`, resolve the ring per area");
    expect(impactAnalysis).toContain("`MUGGLE_RING`");
    expect(impactAnalysis).toContain("](../_shared/decisions/project-resolution.md#rule), its fallbacks included");
  });

  it("impact analysis keeps NO_APP_LOGIC_CHANGE paths out of the uncovered area by reference", () => {
    const impactAnalysis = readSkillFile("do/impact-analysis.md");

    expect(impactAnalysis).toContain("Paths in the `NO_APP_LOGIC_CHANGE` path set defined in [`e2e-acceptance.md`](e2e-acceptance.md) stay out of `uncovered`");
    expect(impactAnalysis).not.toContain("`__snapshots__/`");
  });

  it("drives each area's local address whatever the ring", () => {
    expect(readSkillFile("do/impact-analysis.md")).toContain(
      "`<url>` is the area's local address, which the run drives in every ring: the note's `local` entry for the area, else `Local URL`.",
    );
    expect(readSkillFile("do/impact-analysis.md")).toContain("never a run target");
    expect(readSkillFile("do/e2e-acceptance.md")).toContain("The entry's `url` is the area's local address its cases run against");
    expect(readSkillFile("do/e2e-acceptance.md")).not.toContain("is the address its cases run against and overrides `Local URL`");
    expect(readSkillFile("_shared/resolve-e2e-validation-context.md")).toContain("where `<url>` is the area's local address the run drives");
  });

  it.each(["_shared/resolve-e2e-validation-context.md", "muggle-pr-followup/state-schemas.md", "do/pre-flight.md"])(
    "%s carries the Ring field",
    (relativePath) => {
      expect(readSkillFile(relativePath)).toMatch(/Ring: <ring> \(<source>\) \| open — <rings found>/);
    },
  );

  it("carries the url under the projectId of each e2eScope entry", () => {
    expect(readSkillFile("do/impact-analysis.md")).toMatch(/- projectId: <id>\n\s+url: <url>/);
  });

  it("E2E acceptance runs once per (projectId, url) entry and skips an unsettled area with its reason", () => {
    const e2eAcceptance = readSkillFile("do/e2e-acceptance.md");

    expect(e2eAcceptance).toContain("once per `(projectId, url)` entry");
    expect(e2eAcceptance).toMatch(/reads `open:`.*skipped with that reason/);
    expect(e2eAcceptance).toContain("muggle decision post");
    expect(e2eAcceptance).toContain("--blocks e2e-project");
    expect(e2eAcceptance).not.toMatch(/pathClassification` from impact-analysis and resolve/);
  });

  it("commits the routing-note entry on the change's branch once a project decision is answered", () => {
    const e2eAcceptance = readSkillFile("do/e2e-acceptance.md");

    expect(e2eAcceptance).toMatch(/commit the entry on the change's branch/);
    expect(readSkillFile("do/input-routing.md")).toContain("`e2e-project`");
  });
});

describe("a project answer resumes the cycle", () => {
  const e2eAcceptance = (): string => readSkillFile("do/e2e-acceptance.md");
  const routeStep = (): string => sectionBody(e2eAcceptance(), /^### Step 1\.7:.*$/m);
  const resumeSection = (): string => sectionBody(e2eAcceptance(), /^#### Resuming on a project answer$/m);

  it("defers the question path, defaults and no-PR case to the rule instead of paraphrasing them", () => {
    expect(routeStep()).toContain("](../_shared/decisions/project-resolution.md#ask-when)");
    expect(routeStep()).not.toContain("An unsettled area with no PR");
    expect(routeStep()).not.toContain("an unattended run offers none");
  });

  it("ends every exit in a respawn and treats a stale answer as respawn-only", () => {
    expect(resumeSection()).toContain("every exit of this path ends in a respawn");
    expect(resumeSection()).toMatch(/is stale: respawn per \[`respawn-watcher\.md`\]\(respawn-watcher\.md\) and do nothing else/);
    expect(resumeSection()).toMatch(/As the last action, lift a forward hold that is still set and hand off per \[Stage 8\]\(open-prs\/forward\.md#stage-8-handoff\)/);
    expect(resumeSection()).toMatch(/with no hold set, respawn the watcher per \[`respawn-watcher\.md`\]/);
  });

  it("readies the stack before running the answered entry and takes no default-after path", () => {
    expect(resumeSection()).toContain("run Step 0.5, then Steps 2 onward, for the new entry alone");
    expect(resumeSection()).not.toContain("a default taken after its wait");
  });

  it("shows skipped areas on the walkthrough without failing it", () => {
    expect(routeStep()).toContain("passing those areas as the report's `skippedAreas`");
    expect(readSkillFile("muggle-pr-visual-walkthrough/e2e-report-assembly.md")).toContain("become `skippedAreas`");
  });

  it("settles the walkthrough with the entry's tests and repairs its failures before the respawn", () => {
    const section = resumeSection();

    expect(section).toContain("](open-prs/forward.md#stage-7--report-on-the-pr)");
    expect(section).toContain("[`e2e-repair.md`](e2e-repair.md)");
    expect(section.indexOf("e2e-repair.md")).toBeLessThan(section.indexOf("As the last action"));
    expect(section.indexOf("Stage 7")).toBeLessThan(section.indexOf("e2e-repair.md"));
  });

  it("leaves the walkthrough unsettled, with the open decision the only thing pending, when every area is unsettled", () => {
    expect(routeStep()).toMatch(/When every area is unsettled.*Declare no skip code/);
    expect(routeStep()).toContain("MUGGLE_WALKTHROUGH_SKIP: project decision pending");
    expect(routeStep()).toContain("the open `e2e-project` decision is the only thing pending");
  });

  it("keeps the forward hold set while every area is unsettled, so a red check cannot dispatch fix-ci", () => {
    const allUnsettled = routeStep().match(/When every area is unsettled.*$/m)?.[0] ?? "";

    expect(allUnsettled).toContain("Keep the forward hold set, as the readiness halt does");
    expect(allUnsettled).toContain("run no Stage 7, 7.5 or 8, leave `forward_stages_in_flight` set");
    expect(allUnsettled).toContain("](open-prs/forward.md#stage-8-handoff)");
    expect(allUnsettled).toContain("Lifting the hold early would let the red check dispatch fix-ci");
    expect(allUnsettled).not.toContain("arm the watcher as Stage 8 does");
    expect(allUnsettled).not.toContain("`decision-pending`");
    expect(readSkillFile("do/open-prs/forward.md")).toMatch(/^## Stage 8 handoff$/m);
  });

  it("dispatches only a waiting e2e-project answer while the forward hold is set", () => {
    const contract = readSkillFile("muggle-pr-followup/contract.md");
    const hold = sectionBody(contract, /^### Step 3\.5 .*$/m);
    const decisions = sectionBody(contract, /^### Step 3\.6 .*$/m);

    expect(hold).toContain("it dispatches one thing only: a due `e2e-project` decision once Stage 6 is **waiting** on it");
    expect(hold).toContain("`Stage 6 done — SKIPPED (no code): project decision pending`");
    expect(hold).toContain("any other due decision, or an `e2e-project` one before Stage 6 writes that marker, waits undispatched for the handoff tick");
    expect(hold).not.toContain("dispatches a due decision of any `blocks` value");
    expect(decisions).toContain("Under the hold, item 3 dispatches only an `e2e-project` decision whose Stage 6 is waiting on it (Step 3.5)");
    expect(decisions).toContain("(`e2e-decision`, `e2e-project`, `owner-request`, `fix-ci`, `rebase`, `replies`)");
  });

  it("writes the waiting marker the watcher checks when every area is unsettled", () => {
    expect(routeStep()).toContain("`Stage 6 done — SKIPPED (no code): project decision pending — <decision ids>`");
    expect(routeStep()).toContain("**waiting marker**");
    expect(readSkillFile("do/background-e2e.md")).toContain("Step 1.7's waiting marker");
  });

  it("states the waiting-decision exception wherever the hold says nothing dispatches", () => {
    expect(readSkillFile("muggle-pr-followup/state-schemas.md")).toContain(
      "While it is set the tick dispatches nothing but the answer to an `e2e-project` decision Stage 6 is waiting on",
    );
    const forward = readSkillFile("do/open-prs/forward.md");

    expect(forward).toContain("Its one exception is the answer to an `e2e-project` decision Stage 6 is waiting on");
    expect(forward).toContain("The single exception is the answer to the project decision Stage 6 is waiting on");
  });

  it("ends Step 3.6 as the hold's deferral, never Step 4, when nothing is due under the hold", () => {
    const contract = readSkillFile("muggle-pr-followup/contract.md");
    const hold = sectionBody(contract, /^### Step 3\.5 .*$/m);
    const decisions = sectionBody(contract, /^### Step 3\.6 .*$/m);

    expect(hold).toContain("With nothing due, Step 3.6 ends as this hold's deferral, Steps 4–6 skipped, and never falls through to Step 4");
    expect(decisions).toContain(HOLD_GOVERNS_STEP_3_6_CLAUSE);
    expect(decisions).toContain("An unanswered decision blocks only its own work: outside the hold, Steps 4–6 still run");
  });

  it("puts the hold clause ahead of every Step 3.6 exit that names Step 4", () => {
    const decisions = sectionBody(readSkillFile("muggle-pr-followup/contract.md"), /^### Step 3\.6 .*$/m);
    const clauseIndex = decisions.indexOf(HOLD_GOVERNS_STEP_3_6_CLAUSE);
    const stepFourExitIndexes = [...decisions.matchAll(STEP_FOUR_EXIT_PATTERN)].map((match) => match.index ?? -1);

    expect(clauseIndex).toBeGreaterThanOrEqual(0);
    expect(stepFourExitIndexes.length).toBeGreaterThan(0);
    for (const exitIndex of stepFourExitIndexes) {
      expect(exitIndex).toBeGreaterThan(clauseIndex);
    }
    expect(decisions).not.toContain("only its own work: Steps 4–6 still run");
  });

  it("writes one report per cycle that lists every entry and takes the first entry's projectId", () => {
    const report = sectionBody(e2eAcceptance(), /^## Output$/m);

    expect(report).toContain("one per cycle, holding the tests of every `(projectId, url)` entry");
    expect(report).toMatch(/projectId: `<projectId>` — the first entry's/);
    expect(report).toMatch(/entries: `<projectId>` @ `<url>`, \.\.\./);
    expect(report).not.toContain("one report per `(projectId, url)` entry");
  });

  it("upgrades a single-project resume only on confirmed routing before deciding the slot is incomplete", () => {
    const stage = readSkillFile("do/e2e-acceptance.md");
    const upgrade = stage.indexOf("singular `Muggle Test project:`");
    expect(upgrade).toBeGreaterThan(0);
    expect(upgrade).toBeLessThan(stage.indexOf("Missing any → seeding bug"));
    expect(stage).toContain("all entries name that same project");
    expect(stage).toContain("exact project id and URL against `muggle-remote-project-list`");
    expect(stage).toContain("On missing or conflicting evidence, keep the original state and halt");
    expect(stage).toContain("Never replace existing per-area or `open:` entries");
  });

  it("does not treat an all-open projects field as a missing required field", () => {
    const contextFile = readSkillFile("_shared/resolve-e2e-validation-context.md");

    expect(contextFile).toContain("(`Local URL`, `Muggle Test projects:`) is a seeding bug");
    expect(contextFile).not.toContain("a `Muggle Test projects:` line with a project");
    expect(contextFile).toMatch(/field whose lines all read `open:` is present/);
  });

  it("bootstrap records an unsettled area as open and captures the rest", () => {
    const bootstrap = sectionBody(readSkillFile("muggle-pr-followup/bootstrap.md"), /^### Step 6\.5 .*$/m);

    expect(bootstrap).toMatch(/recorded as its `open:` line and does not block the capture/);
    expect(bootstrap).toContain("Stage 6 posts its `e2e-project` decision");
    expect(bootstrap).not.toMatch(/an area the rule leaves with several projects or none, a tenant mismatch/);
  });
});

describe("owner-requests decision file", () => {
  const ownerRequests = (): string => read("owner-requests.md");
  const section = (heading: RegExp): string => sectionBody(ownerRequests(), heading);

  it("carries the four decision headings in order", () => {
    const headingLines = ownerRequests()
      .split("\n")
      .filter((line) => DECISION_HEADINGS.includes(line.trimEnd()))
      .map((line) => line.trimEnd());

    expect(headingLines).toEqual(DECISION_HEADINGS);
  });

  it("names every owner step", () => {
    for (const ownerStep of ["secret", "Gmail", "Slack", "GitHub", "wallet", "handover"]) {
      expect(ownerRequests(), ownerStep).toContain(ownerStep);
    }
  });

  it("checks what the agent holds before asking", () => {
    const evidence = section(/^## Evidence$/m);

    for (const evidenceTool of [
      "muggle-remote-secret-list",
      "muggle-local-gmail-grant-access-token",
      "muggle-remote-slack-channel-list",
      "muggle-remote-github-repository-list",
      "muggle-remote-wallet-payment-method-list",
    ]) {
      expect(evidence, evidenceTool).toContain(evidenceTool);
    }
  });

  it("gives a missing secret the project link and the full entry command", () => {
    const evidence = section(/^## Evidence$/m);

    expect(evidence).toContain("the project's `dashboardUrl`, read with `muggle-remote-project-get`");
    expect(evidence).toContain(
      "`muggle secret enter --project <projectId> --purpose \"<why it is needed>\" --field <secretName>=<description>:masked`",
    );
    expect(section(/^## Ask when$/m)).not.toContain("muggle-remote-project-get");
  });

  it("checks a top-up by its balance stop and a re-run, and a payment method by the payment-method list", () => {
    const evidence = section(/^## Evidence$/m);
    const topUpRow = evidence.split("\n").find((line) => line.includes("`owner-wallet-topup`")) ?? "";
    const paymentMethodRow = evidence.split("\n").find((line) => line.includes("`owner-wallet-payment-method`")) ?? "";

    expect(topUpRow).toContain("`**Out of balance:**`");
    expect(topUpRow).toContain("`INSUFFICIENT_BALANCE`");
    expect(topUpRow).toContain("`done` is re-checked by re-running the held case");
    expect(topUpRow).toContain("`details.canViewerPurchase`");
    expect(topUpRow).not.toContain("payment method on file");
    expect(paymentMethodRow).toContain("declined card");
    expect(paymentMethodRow).toContain("`muggle-remote-wallet-payment-method-list` shows a payment method on file");
    expect(ownerRequests()).not.toContain("<walletId>");
  });

  it("states each evidence check as the satisfied state", () => {
    const handoverRow = section(/^## Evidence$/m).split("\n").find((line) => line.startsWith("- `handover`")) ?? "";

    expect(handoverRow).toContain("satisfied when the run's handover state shows a person acted on the step");
    expect(handoverRow).not.toContain("has not yet acted");
  });

  it("gives a missing Gmail grant its connect command", () => {
    expect(section(/^## Evidence$/m)).toContain("Missing: the request carries `muggle gmail connect --project <projectId>`.");
    expect(readSkillFile("_shared/identity-and-inbox.md")).toContain("`muggle gmail connect --project <projectId>`");
  });

  it("never keeps a run waiting, which leaves attended chat asking open", () => {
    const rule = section(/^## Rule$/m);

    expect(rule).toContain("never keeps a run waiting for it");
    expect(rule).not.toContain("waits for it in chat");
  });

  it("delivers muggle-test-feature-local's balance stop per the rule, which asks in chat when attended", () => {
    const balanceStop = readSkillFile("muggle-test-feature-local/SKILL.md")
      .split("\n")
      .find((line) => line.includes("**Out of balance:**"));
    const askWhen = section(/^## Ask when$/m);

    expect(balanceStop).toContain("](../_shared/decisions/owner-requests.md#ask-when)");
    expect(balanceStop).not.toContain("chatQuestions");
    expect(askWhen).toContain(
      "An attended interactive skill with `chatQuestions` not `never` asks in chat, with the question tool ([host equivalents](../host-tool-equivalents.md))",
    );
    expect(askWhen).toContain("a line in its report is not the ask");
    expect(askWhen).toContain("the run reports `Open: owner request");
  });

  it("routes muggle-project-create's empty-wallet refusal to the wallet request, never a top-up call", () => {
    const skill = readSkillFile("muggle-project-create/SKILL.md");

    expect(skill).toContain("raise the `wallet` request per [owner requests](../_shared/decisions/owner-requests.md)");
    for (const spendTool of WALLET_SPEND_TOOL_NAMES) expect(skill, spendTool).not.toContain(spendTool);
  });

  it("delivers on today's paths and links the unattended definition", () => {
    const askWhen = section(/^## Ask when$/m);

    for (const deliveryPath of ["chatQuestions", "muggle decision post", "--blocks owner-request", "Open: owner request"]) {
      expect(askWhen, deliveryPath).toContain(deliveryPath);
    }
    expect(askWhen).toContain("](project-resolution.md#ask-when)");
    expect(askWhen).not.toContain("MUGGLE_UNATTENDED");
  });

  it("keeps attended chat asking for interactive skills", () => {
    expect(section(/^## Ask when$/m)).toMatch(/attended interactive skill with `chatQuestions` not `never` asks in chat/);
  });

  it("hands a muggle-do cycle's request to the owner's channel instead of owning a chat rule", () => {
    const askWhen = section(/^## Ask when$/m);

    expect(askWhen).toContain("](../decision-channels.md)");
    expect(askWhen).not.toContain("never asks in chat");
    expect(askWhen).toContain("including a muggle-do cycle with no PR");
  });

  it("routes Stage 6's balance stop to the wallet request", () => {
    expect(readSkillFile("do/e2e-acceptance.md")).toContain("](../_shared/failure-mode-handling.md#verdicts)");
  });

  it("links Stage 6's owner steps to the evidence as well as the delivery", () => {
    const ownerSteps = readSkillFile("do/e2e-acceptance.md").split("\n").find((line) => line.startsWith("**Owner steps.**")) ?? "";

    expect(ownerSteps).toContain("Before a case that reads a secret or an inbox runs, check that step's [evidence](../_shared/decisions/owner-requests.md#evidence)");
    expect(ownerSteps).toContain("](../_shared/decisions/owner-requests.md#ask-when)");
  });

  it("never carries a secret value", () => {
    expect(ownerRequests()).toContain("never carries a secret value");
    expect(ownerRequests().toLowerCase()).not.toContain("paste");
  });

  it("never spends unasked", () => {
    const rule = ownerRequests();

    for (const walletTool of [...WALLET_SPEND_TOOL_NAMES, "--default-after"]) {
      expect(rule, walletTool).toContain(walletTool);
    }
  });

  it("licenses a spend tool only after a done answer, never after skip", () => {
    const rule = section(/^## Rule$/m);

    const quotedSpendTools = WALLET_SPEND_TOOL_NAMES.map((toolName) => `\`${toolName}\``);
    const spendToolList = `${quotedSpendTools.slice(0, -1).join(", ")} or ${quotedSpendTools[quotedSpendTools.length - 1]}`;

    expect(rule).toContain(`never calls ${spendToolList} until the \`wallet\` request is answered \`done\``);
    expect(rule).toContain("`skip` never licenses a spend");
    expect(rule).not.toContain("unless the owner's request for that spend was answered");
  });

  it("addresses a wallet request from a viewer who cannot buy to the billing owner", () => {
    expect(section(/^## Evidence$/m)).toContain("A refusal whose `details.canViewerPurchase` is `false`");
    expect(ownerRequests()).toContain("organization's billing owner");
  });

  it("re-requests once, then stops with an Open line", () => {
    const afterAnswer = section(/^## After an answer$/m);

    expect(afterAnswer).toContain("re-checks the evidence");
    expect(afterAnswer).toContain("once");
    expect(afterAnswer.indexOf("once")).toBeLessThan(afterAnswer.indexOf("Open:"));
  });

  it("stops a done on the -2 request with the evidence still missing, with no third request", () => {
    const afterAnswer = section(/^## After an answer$/m);
    const resume = sectionBody(readSkillFile("do/e2e-acceptance.md"), /^#### Resuming on an owner-request answer$/m);

    expect(afterAnswer).toContain(
      "A `done` on the `-2` request with the evidence still missing stops with `Open: owner request — <what> — <link or command>`; there is no third request.",
    );
    expect(resume).toContain("**Re-requested** — a `done` on the first request with the evidence still missing");
    expect(resume).toContain("**Stopped** — a `done` on the re-request with the evidence still missing, which posts no further request.");
  });

  it("reuses the case's current id, the -2 id once re-requested, on a whole-suite re-run", () => {
    const currentId = "reuses the case's current id, which is the `-2` id once re-requested";

    expect(readSkillFile("do/e2e-repair.md")).toContain(currentId);
    expect(readSkillFile("do/e2e-acceptance.md")).toContain(`A Stage 7.5 re-run or a whole-suite re-run that reaches the same need while its request is still open ${currentId}`);
  });

  it("posts the request under a stable id and the re-request under the -2 id", () => {
    expect(section(/^## Ask when$/m)).toContain("Id: `owner-<kind>-<subject>`, stable");
    expect(section(/^## After an answer$/m)).toContain("posting `owner-<kind>-<subject>-2` as a new id (the first id stays stable)");
  });

  it("is listed in the decisions README", () => {
    const readme = fs.readFileSync(path.join(DECISIONS_DIR, "README.md"), "utf8");

    expect(readme).toContain("](owner-requests.md)");
  });
});

describe("capability skills link the owner-request rule", () => {
  const OWNER_REQUESTS_LINK = "decisions/owner-requests.md";

  const OWNER_STEP_FILES = [
    "_shared/collect-user-secret.md",
    "muggle-gmail-connect/SKILL.md",
    "_shared/run-handover.md",
    "muggle-test-feature-local/SKILL.md",
    "_shared/failure-mode-handling.md",
    "muggle-prd-import/SKILL.md",
  ];

  it.each(OWNER_STEP_FILES)("%s links the rule", (relativePath) => {
    expect(readSkillFile(relativePath)).toContain(OWNER_REQUESTS_LINK);
  });

  it("collect-user-secret stores what the agent holds", () => {
    const doc = readSkillFile("_shared/collect-user-secret.md");

    expect(doc).toContain("muggle-remote-secret-create");
    expect(doc).toContain("source: agent");
    expect(doc).toMatch(/`muggle-local-secret-entry-request`[^\n]*only in an attended run/);
  });

  it("gmail-connect gives the owner the command", () => {
    const doc = readSkillFile("muggle-gmail-connect/SKILL.md");

    expect(doc).toMatch(/owner-gmail-<projectId>[^\n]*`muggle gmail connect --project <projectId>`/);
  });

  it("handover failure becomes an owner request", () => {
    const unattendedParagraph =
      readSkillFile("_shared/run-handover.md")
        .split("\n\n")
        .find((paragraph) => paragraph.includes("`owner-handover-<testCaseId>`")) ?? "";

    expect(unattendedParagraph).toContain("Needs a person at the computer");
    expect(unattendedParagraph).toContain("the step's instruction");
    expect(unattendedParagraph).toContain("is never started `interactive`");
  });

  it("wallet text never offers a checkout", () => {
    const doc = readSkillFile("_shared/failure-mode-handling.md");
    const localRunLine = doc.split("\n").find((line) => line.startsWith("- **Local run**")) ?? "";
    const refusedLine = doc.split("\n").find((line) => line.startsWith("- **Remote tool refused**")) ?? "";

    expect(doc).toContain("owner request");
    expect(localRunLine).toContain("`owner-wallet-topup`");
    expect(refusedLine).toContain("the billing link as `dashboardUrl`");
    expect(refusedLine).toContain("](decisions/owner-requests.md#evidence)");
    expect(refusedLine).not.toContain("canViewerPurchase");
    expect(doc).not.toContain("<walletId>");
    for (const walletTool of WALLET_SPEND_TOOL_NAMES) {
      expect(doc, walletTool).not.toContain(walletTool);
      expect(readSkillFile("muggle-prd-import/SKILL.md"), walletTool).not.toContain(walletTool);
    }
  });

  it("model key comes from the environment", () => {
    const doc = readSkillFile("muggle-model-source/SKILL.md");

    expect(doc).toContain("MUGGLE_LLM_PROVIDER");
    expect(doc).toContain("MUGGLE_LLM_API_KEY");
    expect(doc).toMatch(/outrank the stored choice/);
    expect(doc).toContain("Studio's own providers never read `ANTHROPIC_API_KEY`.");
    expect(doc).not.toContain("never bills a run");
  });

  it("model-source keeps the chat-key rule out of its unattended section", () => {
    const doc = readSkillFile("muggle-model-source/SKILL.md");

    expect(sectionBody(doc, /^## Steps$/m)).toContain("**Never collect an API key in chat**");
    expect(sectionBody(doc, /^## Unattended$/m)).not.toContain("muggle llm-source` in their own terminal");
  });

  it.each(["_shared/collect-user-secret.md", "muggle-gmail-connect/SKILL.md"])(
    "%s links the unattended definition and adds no trigger of its own",
    (relativePath) => {
      const doc = readSkillFile(relativePath);

      expect(doc).toMatch(/\[unattended\]\((?:\.\.\/_shared\/)?decisions\/project-resolution\.md#ask-when\)/);
      expect(doc).not.toMatch(/not at this computer|away from this computer/);
    },
  );

  it("collect-user-secret takes the secret owner action from the rule", () => {
    expect(readSkillFile("_shared/collect-user-secret.md")).toContain("](decisions/owner-requests.md#evidence)");
  });
});

describe("an answered owner request reaches muggle-do", () => {
  const OWNER_REQUESTS_LINK = "../_shared/decisions/owner-requests.md";

  it("input routing sends blocks=owner-request to the resume section", () => {
    const decisionAnswerMode = readSkillFile("do/input-routing.md").match(/^0\. \*\*Decision answer\*\*.*$/m)?.[0] ?? "";

    expect(decisionAnswerMode).toContain(
      "`owner-request` → [`e2e-acceptance.md`](e2e-acceptance.md#resuming-on-an-owner-request-answer)",
    );
    expect(headingAnchors(readSkillFile("do/e2e-acceptance.md"))).toContain("resuming-on-an-owner-request-answer");
  });

  it("the watcher dispatches it", () => {
    const contract = readSkillFile("muggle-pr-followup/contract.md");
    const dispatchStep = sectionBody(contract, /^### Step 3\.6 .*$/m);
    const directiveLine = dispatchStep.match(/^ {3}- Any other directive .*$/m)?.[0] ?? "";
    const decisionsField = readSkillFile("muggle-pr-followup/state-schemas.md").match(/^- `decisions`: .*$/m)?.[0] ?? "";

    expect(directiveLine).toContain("`owner-request`");
    expect(decisionsField).toContain("`owner-request`");
  });

  it("a case blocked on an owner step is held, not repaired", () => {
    const repair = readSkillFile("do/e2e-repair.md");
    const unrepairedCases = sectionBody(repair, /^## Unrepaired cases$/m);
    const ownerRequestEntry = repair.split("\n\n").find((paragraph) => paragraph.includes("`owner request <id>`")) ?? "";

    expect(ownerRequestEntry).toContain("`repairHold`");
    expect(ownerRequestEntry).toContain("`owner-decision`");
    expect(ownerRequestEntry).toContain("`bucket: owner-request`");
    expect(ownerRequestEntry).toContain("`rootCause` set to the request's `<what>`");
    expect(ownerRequestEntry).toContain(OWNER_REQUESTS_LINK);
    expect(ownerRequestEntry).toMatch(/never (?:sent to|enters?) code repair/);
    expect(unrepairedCases).toMatch(/\| `owner-decision` \|[^\n]*owner request/);
  });

  it("fix-ci leaves a case held on an open owner request out of its repair", () => {
    const redWalkthrough = sectionBody(readSkillFile("do/fix-ci.md"), /^### Step 2\.5 .*$/m);
    const readWhy = redWalkthrough.match(/^1\. \*\*Read why\.\*\*.*$/m)?.[0] ?? "";

    expect(readWhy).toContain("reason `owner request <id>` while `muggle decision read` shows that id `open`");
    expect(readWhy).toContain("Drop the cases the marker records with reason `owner open <id>` too");
    expect(headingAnchors(readSkillFile("do/fix-ci.md"))).toContain("step-25--red-e2e-walkthrough-check");
    expect(readSkillFile("do/e2e-repair.md")).toContain("](fix-ci.md#step-25--red-e2e-walkthrough-check)");
  });
});

describe("decision-channels rule", () => {
  const CHANNELS_LINK = "decision-channels.md";
  const channelsRule = (): string => readSkillFile("_shared/decision-channels.md");
  const PUSH_TO_BRANCH_LINK = "vcs/common/push-to-branch.md";
  const CHANNEL_RULE_MARKERS = ["DECISION-CHAT", "DECISION-POSTED", "decisionChannel", "decisionDocument", "channel=spec", "fallback-from"];

  it("carries its three headings in order", () => {
    const headingLines = channelsRule()
      .split("\n")
      .filter((line) => line.startsWith("## "))
      .map((line) => line.trimEnd());

    expect(headingLines).toEqual(["## Channels", "## After posting", "## Answers"]);
  });

  it("names both preferences", () => {
    const rule = channelsRule();

    expect(rule).toContain("`decisionChannel`");
    expect(rule).toContain("`decisionDocument`");
  });

  it.each(["decisionChannel", "decisionDocument"])("the %s gate doc links the rule", (key) => {
    expect(readSkillFile(`muggle-preferences/preference-gates/${key}.md`)).toContain("](../../_shared/decision-channels.md)");
  });

  it("states the default and fallback of each document choice", () => {
    const channels = sectionBody(channelsRule(), /^## Channels$/m);

    expect(channels).toMatch(/`auto`[^\n]*spec document[^\n]*PR head[^\n]*noted when the slot recorded a spec document[^\n]*silent when it recorded none/);
    expect(channels).toMatch(/`spec`[^\n]*fallback to the PR is always noted/);
    expect(channels).toMatch(/`MUGGLE_UNATTENDED=1`[^\n]*`CI`[^\n]*`chatQuestions=never`/);
  });

  it("names the three output lines and the fallback marks", () => {
    const rule = channelsRule();

    expect(rule).toContain("DECISION-POSTED id=<id> channel=pr comment=<n> url=<url>");
    expect(rule).toContain("DECISION-POSTED id=<id> channel=spec doc=<path> push=required");
    expect(rule).toContain("DECISION-CHAT id=<id>");
    expect(rule).toContain("fallback-from=<channel>");
    expect(rule).toContain("_Asked here because <reason>._");
  });

  it("keeps one decision in one place", () => {
    const rule = channelsRule();

    expect(rule).toMatch(/one decision, one place/i);
    expect(rule).toMatch(/idempotent per id/i);
  });

  it("pushes a spec block before the work waits, and re-posts on the PR when the push fails", () => {
    const afterPosting = sectionBody(channelsRule(), /^## After posting$/m);

    expect(afterPosting).toContain("channel=spec");
    expect(afterPosting).toContain("push=required");
    expect(afterPosting).toContain(`](${PUSH_TO_BRANCH_LINK})`);
    expect(afterPosting).toContain("--channel pr --fallback-reason");
    expect(afterPosting).toMatch(/removes the block from the working-tree file/);
  });

  it("keeps a replaced spec block out of the next push: the removal is committed, or the unpushed commit reset", () => {
    const afterPosting = sectionBody(channelsRule(), /^## After posting$/m);

    expect(afterPosting).toMatch(/commit the removal, or reset that commit, before the next push/);
    expect(afterPosting).toMatch(/When `post` warns that it could not remove the block, remove it from the file the warning names/);
  });

  it("commits the Decided mark read writes, with the resumed work's push or on its own", () => {
    const answers = sectionBody(channelsRule(), /^## Answers$/m);

    expect(answers).toMatch(/marks the block `Decided: <n> — <option>\.` in the working tree's spec file/);
    expect(answers).toMatch(/Commit that file before the resumed work starts/);
    expect(answers).toMatch(/goes out with that work's next push, or is pushed on its own[^\n]*when the resumed work pushes nothing/);
  });

  it("asks in chat with the question tool on DECISION-CHAT, carrying the decision's shape", () => {
    const afterPosting = sectionBody(channelsRule(), /^## After posting$/m);

    expect(afterPosting).toMatch(/`DECISION-CHAT`[^\n]*question tool/);
    for (const shapePart of ["question", "options", "default", "what it blocks", "when the default applies"]) {
      expect(afterPosting, shapePart).toContain(shapePart);
    }
    expect(channelsRule()).toMatch(/chat is the one channel in which a muggle-do cycle asks in the session/);
  });

  it("makes the lines printed under DECISION-CHAT the question to ask, never a report line or a PR note", () => {
    const chatBullet = sectionBody(channelsRule(), /^## After posting$/m).split("\n").find((line) => line.startsWith("- `DECISION-CHAT`")) ?? "";

    expect(chatBullet).toMatch(/the lines printed under it are the question to ask/);
    expect(chatBullet).toMatch(/carrying the decision's shape from those lines/);
    expect(chatBullet).toMatch(/Never answer it with a line in the report or a note on the PR/);
  });

  it("never-block acts on any non-posted line per the rule, without stating the channel rule", () => {
    const neverBlock = readSkillFile("_shared/never-block.md");

    expect(neverBlock).toContain("Any other line it prints is acted on per [decision channels](decision-channels.md).");
  });

  it("the owner-request ask acts on the line post prints per the rule", () => {
    const askWhen = sectionBody(readSkillFile("_shared/decisions/owner-requests.md"), /^## Ask when$/m);

    expect(askWhen).toContain("then acts on the line `post` prints per [decision channels](../decision-channels.md)");
  });

  it.each([
    ["do/e2e-acceptance.md", "../_shared/decision-channels.md"],
    ["do/design.md", "../_shared/decision-channels.md"],
    ["do/e2e-repair.md", "../_shared/decision-channels.md"],
    ["do/fix-ci.md", "../_shared/decision-channels.md"],
    ["do/resolve-conflicts.md", "../_shared/decision-channels.md"],
    ["do/respawn-watcher.md", "../_shared/decision-channels.md"],
    ["muggle-pr-followup/bootstrap.md", "../_shared/decision-channels.md"],
  ])("%s tells the agent to act on the line post prints, per the rule", (relativePath, channelsLink) => {
    const doc = readSkillFile(relativePath);
    const postCount = (doc.match(/^\s*muggle decision post /gm) ?? []).length;
    const clauseCount = (doc.match(new RegExp(`[Aa]ct(?:ing)? on the line \`post\` prints per \\[decision channels\\]\\(${channelsLink.replace(/\./g, "\\.")}\\)`, "g")) ?? []).length;

    expect(postCount).toBeGreaterThan(0);
    expect(clauseCount).toBeGreaterThanOrEqual(postCount);
  });

  it("Stage 6's owner steps act on the line post prints per the rule", () => {
    const ownerSteps = readSkillFile("do/e2e-acceptance.md").split("\n").find((line) => line.startsWith("**Owner steps.**")) ?? "";

    expect(ownerSteps).toContain("(act on the line `post` prints per [decision channels](../_shared/decision-channels.md))");
  });

  it("applies a chat answer in the same turn through the call site's Answers handler", () => {
    const answers = sectionBody(channelsRule(), /^## Answers$/m);

    expect(answers).toMatch(/no watcher dispatches it\. Apply the answer in the same turn through the call site's Answers handler, as if it were dispatched with that choice/);
  });

  it("no skill that posts a decision claims the session never asks or that the decision sits on the PR", () => {
    const markdownUnder = (directory: string): string[] =>
      fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const entryPath = path.join(directory, entry.name);
        if (entry.isDirectory()) return markdownUnder(entryPath);
        return entry.name.endsWith(".md") ? [entryPath] : [];
      });
    const unscopedClaim = /never an in-session question|decision comments? on the PR|on the PR as a decision comment/i;
    const postingFiles = markdownUnder(SKILLS_DIR).filter((filePath) => fs.readFileSync(filePath, "utf8").includes("muggle decision post"));
    const offenders = postingFiles
      .filter((filePath) => unscopedClaim.test(fs.readFileSync(filePath, "utf8")))
      .map((filePath) => path.relative(SKILLS_DIR, filePath));

    expect(postingFiles.length).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });

  it.each([
    ["muggle-preferences/preference-gates/frontloadQuestions.md", "](../../_shared/decision-channels.md)"],
    ["muggle-preferences/preference-gates/chatQuestions.md", "](../../_shared/decision-channels.md)"],
    ["_shared/background-run.md", "](decision-channels.md)"],
    ["_shared/resolve-e2e-validation-context.md", "](decision-channels.md)"],
    ["do/pre-flight.md", "](../_shared/decision-channels.md)"],
  ])("%s sends its open decision to the owner's channel, linking the rule", (relativePath, channelsLink) => {
    const doc = readSkillFile(relativePath);

    expect(doc).toContain(channelsLink);
    expect(doc).not.toMatch(/decision comments? on the PR|on the PR as a decision comment/i);
  });

  it("e2e-repair records what post printed, and follows the channel instead of asking nothing", () => {
    const e2eRepair = readSkillFile("do/e2e-repair.md");

    expect(e2eRepair).toContain("<what `post` printed: the comment url, the spec document path, or `chat`>");
    expect(e2eRepair).not.toContain("asks nothing");
    expect(e2eRepair).not.toContain("<comment url>");
    expect(e2eRepair).toContain("a chat decision is asked now, and the cycle goes on with the answer");
  });

  it("answers a decision by tick, reply or id-qualified reply, and never by a bare reply on a spec block", () => {
    const answers = sectionBody(channelsRule(), /^## Answers$/m);

    expect(answers).toMatch(/^- PR and spec channels: reply `\/muggle <id> <n>`/m);
    expect(answers).not.toMatch(/^- Any channel/m);

    expect(answers).toContain("/muggle <id> <n>");
    expect(answers).toContain("/muggle <id> other: <text>");
    expect(answers).toMatch(/bare `\/muggle <n>` never answers a spec block/);
    expect(answers).toContain("muggle decision read");
  });

  it("answers a chat decision in the session, since chat writes no record", () => {
    const answers = sectionBody(channelsRule(), /^## Answers$/m);

    expect(answers).toMatch(/^- Chat: answered in the session through the question tool; it writes no record/m);
  });

  it("never ticks a box for the owner", () => {
    expect(sectionBody(channelsRule(), /^## Answers$/m)).toMatch(/The agent never ticks a box/);
  });

  it("never-block ends the turn only when post prints a posted line", () => {
    const neverBlock = readSkillFile("_shared/never-block.md");

    expect(neverBlock).toContain("When `post` prints a posted line, the turn then ends");
    expect(neverBlock).not.toMatch(/\)\); the turn then ends/);
  });

  it("pre-flight's state template writes the Working tree line the note describes", () => {
    const preFlight = readSkillFile("do/pre-flight.md");
    const template = preFlight.slice(preFlight.indexOf("# Session state"), preFlight.indexOf("## Blockers\n"));

    expect(template).toContain("- Working tree: <absolute path of the change's worktree>");
    expect(preFlight).toMatch(/`Working tree:` is the slot's checkout, an absolute path, one line per repo when multi-repo/);
  });

  it.each(["_shared/never-block.md", "_shared/decisions/owner-requests.md"])("%s links the rule and keeps no channel rule of its own", (relativePath) => {
    const doc = readSkillFile(relativePath);

    expect(doc).toContain(CHANNELS_LINK);
    for (const marker of CHANNEL_RULE_MARKERS) expect(doc, marker).not.toContain(marker);
  });

  it("pre-flight records Spec document only for a path in the PR's repo", () => {
    const preFlight = readSkillFile("do/pre-flight.md");

    expect(preFlight).toContain("- Spec document: <repo-relative path> | none");
    expect(preFlight).toMatch(/only for a path in the PR's repo/);
    expect(preFlight).toContain("](../_shared/decision-channels.md)");
  });

  it("the design slot replaces the copied Spec document and Working tree lines, and the build slot records the design doc", () => {
    const design = readSkillFile("do/design.md");

    expect(design).toMatch(/`Spec document` by the doc's repo-relative home path/);
    expect(design).toMatch(/`Working tree` by the design worktree's absolute path, each in place so the block keeps one line of each/);
    expect(design).not.toContain("`Spec document: <repo-relative home path>`");
    expect(design).toMatch(/build slot[^\n]*`Spec document:`/);
  });

  it("the watcher's read treats a decision it could not settle as a warning, not a broken install", () => {
    const decisionsStep = sectionBody(readSkillFile("muggle-pr-followup/contract.md"), /^### Step 3\.6 — Decisions answered on the PR$/m);

    expect(decisionsStep).toMatch(/A stderr line under exit 0 names a decision this read could not settle; it stays open for the next tick/);
    expect(decisionsStep).not.toMatch(/A non-zero exit is a broken install/);
  });

  it("the server-signed push builds on the fetched head and leases on it", () => {
    const recipe = readSkillFile("_shared/vcs/github/signed-commits.md");

    expect(recipe).toMatch(/Integrate the remote head before staging: `git fetch origin <branch>`, record `git rev-parse origin\/<branch>` as the \*\*built-on head\*\*/);
    expect(recipe).toMatch(/`expectedHeadOid` = the built-on head from step 2/);
    expect(recipe).not.toMatch(/`expectedHeadOid` = the branch's current remote head/);
  });

  it("chat writes no record, and shipped skills name no internal spec repo", () => {
    const stateSchemas = readSkillFile("muggle-pr-followup/state-schemas.md");

    expect(stateSchemas).toContain('"channel": "pr" | "spec" | "ticket",');
    expect(stateSchemas).toMatch(/A decision asked in chat writes no record/);
    for (const relativePath of ["do/pre-flight.md", "muggle-pr-followup/state-schemas.md"]) {
      expect(readSkillFile(relativePath), relativePath).not.toContain("muggle-ai-brain");
    }
  });

  it("decisionDocument applies to chat's fallback and notes spec's fallback", () => {
    const gateDoc = readSkillFile("muggle-preferences/preference-gates/decisionDocument.md");

    expect(gateDoc).not.toMatch(/no effect under `decisionChannel = chat`/);
    expect(gateDoc).toMatch(/Under `decisionChannel = chat` it picks the document a decision falls back to/);
    expect(gateDoc).toMatch(/## Under `spec`\s+The change's spec document; when it cannot be used, the pull request, with the fallback always noted/);
  });

  it("state-schemas documents both slot lines post reads", () => {
    const stateSchemas = readSkillFile("muggle-pr-followup/state-schemas.md");

    expect(stateSchemas).toContain("- Spec document: <repo-relative path> | none");
    expect(stateSchemas).toContain("- Working tree: <absolute path>");
  });

  it("the watcher wakes on a spec-block answer at a new head", () => {
    expect(readSkillFile("muggle-pr-followup/arm-watcher.md")).toMatch(/spec block[^\n]*one ticked box[^\n]*new head/);
  });

  it("the watcher wakes on a ticket decision's PR reply every poll and its Linear answer", () => {
    expect(readSkillFile("muggle-pr-followup/arm-watcher.md")).toMatch(
      /ticket decision: a PR reply `\/muggle <id> <n>` naming it, read on every poll, or an answer on its Linear issue/,
    );
  });

  it("push-to-branch integrates the remote head and never force-pushes over another author's commit", () => {
    const push = readSkillFile(`_shared/${PUSH_TO_BRANCH_LINK}`);

    expect(push).toMatch(/integrates? the remote head before pushing/i);
    expect(push).toMatch(/never force-push(?:es)? over another author's commit/i);
  });

  describe("ticket channel", () => {
    const channels = (): string => channelsRule();

    it("names the ticket document, its status line and the key it posts with", () => {
      const sections = `${sectionBody(channels(), /^## Channels$/m)}\n${sectionBody(channels(), /^## After posting$/m)}`;

      expect(sections).toContain("DECISION-POSTED id=<id> channel=ticket issue=<identifier> url=<comment url>");
      expect(sections).toContain("`ticket`");
      expect(sections).toContain("`LINEAR_API_KEY`");
      expect(sections).toContain("--channel ticket");
      expect(sections).toContain("no ticket is recorded for this work");
      expect(sections).toContain("LINEAR_API_KEY is not set where this agent runs");
    });

    it("ends the turn after a ticket post and reports the issue link while other work goes on", () => {
      const afterPosting = sectionBody(channels(), /^## After posting$/m);
      const ticketBullet = afterPosting.split("\n").find((line) => line.startsWith("- `channel=ticket`")) ?? "";

      expect(ticketBullet).toMatch(/keeps? working on what the decision does not block/i);
      expect(ticketBullet).toMatch(/reports? the issue link/);
      expect(ticketBullet).toMatch(/watcher resumes the blocked work/);
    });

    it("reports a fallback from the ticket to the PR, and raises the key request once", () => {
      const afterPosting = sectionBody(channels(), /^## After posting$/m);
      const fallbackBullet = afterPosting.split("\n").find((line) => line.startsWith("- `fallback-from=ticket`")) ?? "";

      expect(fallbackBullet).toMatch(/follow `channel=pr`/);
      expect(fallbackBullet).toContain("`**Decision fallback:** <id> — asked on the PR instead of the ticket because <fallbackReason>`");
      expect(fallbackBullet).toMatch(/`post` prints the report line/);
      expect(fallbackBullet).toMatch(/copy it verbatim into the closing message/);
      expect(fallbackBullet).toMatch(/audit trail's `Missing:` line/);
      expect(readSkillFile("do/audit-trail.md")).toMatch(/moved from the ticket to the PR goes on `Missing:` as the `\*\*Decision fallback:\*\*` line `post` printed/);
      expect(readSkillFile("do/open-prs/forward.md")).toContain("**Decision fallback:** `<id> — asked on the PR instead of the ticket because <reason>`");
      expect(fallbackBullet).toContain("`owner-linear-api-key`");
      expect(fallbackBullet).toMatch(/`owner-linear-api-key` owner request once, posted with `--channel pr`/);
      expect(readSkillFile("_shared/decisions/owner-requests.md")).toMatch(/owner-linear-api-key[^\n]*`muggle decision post --channel pr`/);
    });

    it("answers in the decision's thread, and a top-level bare reply only when it was the sole open ticket decision", () => {
      const answers = sectionBody(channels(), /^## Answers$/m);

      expect(answers).toContain("/muggle other: <text>");
      expect(answers).toMatch(/top-level bare reply counts only when it was the sole ticket decision open on that issue when written/);
      expect(answers).toMatch(/`\/muggle <id> <n>` anywhere on the issue/);
      expect(answers).toMatch(/first eligible answer wins/i);
      expect(answers).toMatch(/one receipt reply/);
      expect(answers).toMatch(/counting every PR's decisions there/);
      expect(answers).toMatch(/another PR's open decision on the issue carries the same id, when only a reply in its thread does/);
      expect(answers).toMatch(/not among the issue's first 100 comments, only replies in its thread count/);
      expect(answers).toMatch(/Any member of the Linear workspace can answer on the ticket; a comment Linear names no user for/);
    });

    it("needs LINEAR_API_KEY where the watch loop runs, and reports read errors as warnings", () => {
      const rule = channels();

      expect(rule).toMatch(/`LINEAR_API_KEY` must be set where the watch loop runs/);
      expect(rule).toMatch(/`muggle decision read` reports a Linear error as a warning and exits 0/);
    });

    it("pre-flight records the Ticket line the request names, and state-schemas documents it with the record fields", () => {
      const preFlight = readSkillFile("do/pre-flight.md");
      const stateSchemas = readSkillFile("muggle-pr-followup/state-schemas.md");

      expect(preFlight).toContain("- Ticket: <Linear identifier or URL | none>");
      expect(stateSchemas).toContain("- Ticket: <Linear identifier or URL | none>");
      expect(stateSchemas).toContain('"channel": "pr" | "spec" | "ticket",');
      for (const field of ["ticketIssueId", "ticketIdentifier", "ticketCommentId", "ticketUrl"]) {
        expect(stateSchemas, field).toContain(`\`${field}\``);
      }
      expect(stateSchemas).toContain('"fallbackFrom": "chat" | "pr" | "spec" | "ticket" | null,');
    });

    it("keeps ticket a decisionDocument value, never a decisionChannel value", () => {
      const documentDoc = readSkillFile("muggle-preferences/preference-gates/decisionDocument.md");
      const channelDoc = readSkillFile("muggle-preferences/preference-gates/decisionChannel.md");

      expect(documentDoc).not.toContain("`ticket` is not a value");
      expect(documentDoc).toContain("Allowed values: `auto` / `spec` / `pr` / `ticket`.");
      expect(documentDoc).toMatch(/## Under `ticket`[\s\S]*`LINEAR_API_KEY`/);
      expect(channelDoc).toMatch(/`ticket` is not a value of `decisionChannel`; it is `decisionDocument=ticket`/);
    });

    it("owner-requests treats a missing LINEAR_API_KEY as a one-time owner request", () => {
      const ownerRequests = readSkillFile("_shared/decisions/owner-requests.md");

      expect(ownerRequests).toMatch(/`LINEAR_API_KEY`[^\n]*one-time/);
    });
  });
});
