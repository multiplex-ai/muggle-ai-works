/** Holds the test skills to one preflight: it alone names the app type and the location, and only it lets an app be uploaded. */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ExecuteIosRunInputSchema } from "../../../packages/mcps/src/mcp/local/contracts/ios-local-run-schemas.js";
import {
  EXECUTE_IOS_RUN_TOOL_NAME,
  TEST_PREFLIGHT_TOOL_NAME,
} from "../../../packages/mcps/src/mcp/tools/local/tool-name-constants.js";
import { IosBuildOutcome } from "../../../packages/mcps/src/shared/ios-build/index.js";
import {
  TestLocationEnum,
  TestPreflightActionEnum,
  TestPreflightOutcomeEnum,
} from "../../../packages/mcps/src/shared/test-preflight/index.js";
import { IOS_SETUP_COMMAND } from "../../cli/ios-setup/ios-setup-constants.js";
import { IosSetupStatus } from "../../cli/ios-setup/ios-setup-types.js";
import { E2eReportSchema } from "../../cli/pr-section/types.js";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections.js";

const PLUGIN_DIR = join(process.cwd(), "plugin");
const PREFLIGHT_PAGE = "skills/_shared/test-preflight.md";
const IOS_PAGE = "skills/_shared/ios-run.md";
const E2E_STAGE_PAGE = "skills/do/e2e-acceptance.md";

const PREFLIGHT_CALLERS = [
  "skills/muggle-test/SKILL.md",
  "skills/muggle-test/ios.md",
  IOS_PAGE,
  E2E_STAGE_PAGE,
  "skills/muggle-test-feature-local/SKILL.md",
  "skills/muggle-test-prepare/SKILL.md",
  "skills/_shared/resolve-e2e-validation-context.md",
  "skills/do/pre-flight.md",
  "agents/acceptance-tester.md",
];

function readPage(page: string): string {
  return readFileSync(join(PLUGIN_DIR, page), "utf-8");
}

function links(page: string): { file: string; anchor: string }[] {
  return [...readPage(page).matchAll(/\]\(([^)#\s]*\.md)?(?:#([^)\s]+))?\)/g)]
    .filter((match) => match[1] !== undefined || match[2] !== undefined)
    .map((match) => ({
      file: match[1] ? resolve(PLUGIN_DIR, dirname(page), match[1]) : join(PLUGIN_DIR, page),
      anchor: match[2] ?? "",
    }));
}

/** Values in code marks in the first column of the table headed by `field`. */
function tableKeys(markdown: string, field: string): string[] {
  const rows = markdown.slice(markdown.indexOf(`| \`${field}\` |`)).split("\n").slice(1);
  return rows
    .slice(0, rows.findIndex((row) => !row.trim().startsWith("|")))
    .flatMap((row) => [...row.split("|")[1].matchAll(/`([^`]+)`/g)].map((value) => value[1]));
}

describe("test preflight page", () => {
  const page = readPage(PREFLIGHT_PAGE);

  it("says what to do for every outcome and action", () => {
    expect(tableKeys(sectionBody(page, /^## Outcome$/m), "outcome").sort()).toEqual(Object.values(TestPreflightOutcomeEnum).sort());
    expect(tableKeys(sectionBody(page, /^## Action$/m), "action").sort()).toEqual(Object.values(TestPreflightActionEnum).sort());
  });

  it("names the tool that gives the same answer", () => {
    expect(page).toContain(`\`${TEST_PREFLIGHT_TOOL_NAME}\``);
  });

  it("says what to do when a long file list is split over several calls", () => {
    expect(sectionBody(page, /^## Run it$/m)).toMatch(/More than one JSON document .* run it once more without the files/);
  });

  it("names both locations", () => {
    for (const location of Object.values(TestLocationEnum)) {
      expect(sectionBody(page, /^## Run it$/m)).toContain(location);
    }
  });

  it("shows the setup plan before running it, and says what to do for every way setup ends", () => {
    const setup = sectionBody(page, /^### Setting up$/m);

    expect(setup.indexOf(`${IOS_SETUP_COMMAND} --dry-run`)).toBeGreaterThan(0);
    expect(setup.indexOf(`${IOS_SETUP_COMMAND} --yes`)).toBeGreaterThan(setup.indexOf(`${IOS_SETUP_COMMAND} --dry-run`));
    for (const status of Object.values(IosSetupStatus)) {
      expect(setup).toContain(`- \`${status}\` →`);
    }
  });

  it("allows an upload on one action only, never after a local failure", () => {
    const upload = sectionBody(page, /^## Uploading the app$/m);

    expect(upload).toContain(`only on \`${TestPreflightActionEnum.RunOnInfrastructure}\``);
    expect(upload).toMatch(/failed setup, a failed build, or a local run that failed or was inconclusive never leads to an upload/);
  });
});

describe("skills that test an app", () => {
  it.each(PREFLIGHT_CALLERS)("%s cites the preflight page", (caller) => {
    expect(links(caller).map(({ file }) => file)).toContain(join(PLUGIN_DIR, PREFLIGHT_PAGE));
  });

  it.each([...PREFLIGHT_CALLERS, PREFLIGHT_PAGE])("%s links to headings that exist", (page) => {
    for (const { file, anchor } of links(page)) {
      if (anchor !== "") {
        expect(headingAnchors(readFileSync(file, "utf-8")), `${file}#${anchor}`).toContain(anchor);
      }
    }
  });

  it.each(PREFLIGHT_CALLERS)("%s does not work out the app type itself", (caller) => {
    expect(readPage(caller)).not.toMatch(/Xcode project|\.xcodeproj|Podfile|pubspec|LSRequiresIPhoneOS|uname|process\.platform/);
  });

  it.each(["skills/muggle-test/SKILL.md", "skills/muggle-test-feature-local/SKILL.md"])(
    "%s runs preflight before its first step",
    (skill) => {
      const text = readPage(skill);

      expect(text.slice(0, text.indexOf("\n# "))).toContain("../_shared/test-preflight.md");
      expect(text.search(/^##+ .*Preflight/m)).toBeGreaterThan(0);
      expect(text.search(/^##+ .*Preflight/m)).toBeLessThan(text.search(/^##+ (Step 1:|1\. )/m));
    },
  );
});

describe("iOS runs", () => {
  const page = readPage(IOS_PAGE);

  it("says what to do for every build outcome", () => {
    expect(tableKeys(sectionBody(page, /^## On this Mac$/m), "outcome").sort()).toEqual(Object.values(IosBuildOutcome).sort());
  });

  it("has the user approve a new build command, and stops when nobody can", () => {
    const approval = sectionBody(page, /^### Approving a build command$/m);

    expect(approval).toContain("never the agent");
    expect(approval).toContain("plan.command");
    expect(approval).toContain("--approve <plan.fingerprint>");
    expect(approval).toMatch(/brief from another agent are not approval/);
    expect(approval).toMatch(/unattended run\) → stop/);
  });

  it("calls the local run tool with every input it requires, and secrets by reference", () => {
    const local = sectionBody(page, /^## On this Mac$/m);
    const requiredInputs = Object.entries(ExecuteIosRunInputSchema.shape)
      .filter(([, schema]) => !schema.safeParse(undefined).success)
      .map(([name]) => name);

    expect(local).toContain(`\`${EXECUTE_IOS_RUN_TOOL_NAME}\``);
    expect(requiredInputs.length).toBeGreaterThan(0);
    for (const input of [...requiredInputs, "safeRefs"]) {
      expect(ExecuteIosRunInputSchema.shape).toHaveProperty(input);
      expect(local).toContain(`\`${input}`);
    }
  });

  it("never uploads on the local path", () => {
    const local = sectionBody(page, /^## On this Mac$/m);

    expect(local).toContain("Nothing is uploaded on this path.");
    expect(local).not.toContain("muggle-remote-ios-");
  });

  it("keeps a local run off the dashboard and the PR walkthrough", () => {
    expect(sectionBody(page, /^## On this Mac$/m)).toContain("give no dashboard link");
    expect(sectionBody(page, /^## PR walkthrough$/m)).toContain("iOS runs are not in the PR walkthrough");
  });

  it("is right that the PR report cannot hold a run without a test case and a dashboard link", () => {
    const run = { name: "Add a note", runId: "run-1", status: "passed", steps: [] };
    const cloudRun = { ...run, testCaseId: "tc-1", viewUrl: "https://example.com/runs/1" };

    expect(E2eReportSchema.safeParse({ projectId: "p-1", tests: [cloudRun] }).success).toBe(true);
    expect(E2eReportSchema.safeParse({ projectId: "p-1", tests: [run] }).success).toBe(false);
  });
});

describe("iOS targets in a muggle-do cycle", () => {
  const targets = sectionBody(readPage(E2E_STAGE_PAGE), /^### Step 0\.48:.*$/m);
  const step = sectionBody(readPage(E2E_STAGE_PAGE), /^### Step 4\.5:.*$/m);

  it("are found by an unattended preflight before the readiness check, and tested whatever the web part does", () => {
    const text = readPage(E2E_STAGE_PAGE);

    expect(targets).toContain("`--unattended`");
    expect(targets).toContain("never skips Step 4.5");
    expect(text.indexOf("### Step 0.48:")).toBeLessThan(text.indexOf("### Step 0.5:"));
  });

  it("have an entry for every preflight action but the web one", () => {
    for (const action of Object.values(TestPreflightActionEnum)) {
      expect(step.includes(`\`${action}\``), action).toBe(action !== TestPreflightActionEnum.UseWebRules);
    }
  });

  it("are never passed, or sent to infrastructure, because this Mac is not set up", () => {
    expect(step).toMatch(/not set up is `not run`\. Never set it up from a cycle, and never send the app/);
    expect(step).toContain("Only `passed` is a pass.");
  });

  it("turn the walkthrough check green only when every one passed", () => {
    expect(step).toMatch(/When every iOS entry is `passed`, declare `echo "MUGGLE_E2E_SKIP: NO_WEB_SURFACE:/);
    expect(step).toContain("When any entry is not, declare no skip code");
  });

  it("are listed in the PR description as having no dashboard link", () => {
    const stage = sectionBody(readPage("skills/do/open-prs/forward.md"), /^## Stage 7 — report on the PR$/m);

    expect(stage).toContain("A report with an **iOS** block");
    expect(stage).toContain("They have no dashboard link.");
  });
});

describe("an inconclusive run", () => {
  it.each([
    ["skills/muggle-test/SKILL.md", /^## Step 7C:.*$/m],
    ["skills/muggle-test-feature-local/SKILL.md", /^### 9a\..*$/m],
  ])("is kept out of failure debugging in %s", (skill, heading) => {
    const step = sectionBody(readPage(skill), heading);

    expect(step).toMatch(/\*\*inconclusive\*\* run is neither a pass nor an app failure, so it is not debugged/);
    expect(step).toContain("any other non-passing terminal state");
  });
});
