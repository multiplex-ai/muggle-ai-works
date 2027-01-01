/** Static contract of the brain steps in muggle-do after the build: proposals, the update on merge, and the public-repository check. */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections";

const SKILLS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..", "plugin", "skills");
const read = (skillPath: string): string => fs.readFileSync(path.join(SKILLS_DIR, skillPath), "utf8").replace(/\r\n/g, "\n");

const cleanup = read("do/cleanup.md");
const procedure = sectionBody(cleanup, /^## Procedure$/m);
const brainUpdate = sectionBody(cleanup, /^## Brain update$/m);
const nextStep = read("do/next-step.md");
const brainLines = sectionBody(nextStep, /^## Brain lines$/m);
const closingComment = sectionBody(nextStep, /^## Closing comment$/m);
const addressReviews = read("do/address-reviews.md");
const replies = sectionBody(addressReviews, /^#### 4g\..*$/m);
const forward = read("do/open-prs/forward.md");
const openPr = sectionBody(forward, /^## Stage 5\.5 — open the PR$/m);
const update = read("do/open-prs/update.md");
const pushToBranch = read("_shared/vcs/common/push-to-branch.md");
const brainCheck = sectionBody(pushToBranch, /^## Brain check$/m);

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds every section under test", () => {
    for (const body of [procedure, brainUpdate, brainLines, closingComment, replies, openPr, brainCheck]) {
      expect(body.length).toBeGreaterThan(50);
    }
  });

  it("links the brain check at a heading that exists, from every step that publishes", () => {
    expect(headingAnchors(pushToBranch)).toContain("brain-check");
    for (const body of [closingComment, replies, openPr, update]) expect(body).toContain("push-to-branch.md#brain-check");
  });
});

describe("the brain update never holds up the merged PR's cleanup", () => {
  it("runs after the record is captured and before teardown", () => {
    const captureAt = procedure.search(/^4\. \*\*Capture/m);
    const updateAt = procedure.search(/^4\.7\. \*\*Update the brain/m);
    const teardownAt = procedure.search(/^5\. \*\*Teardown/m);
    expect(captureAt).toBeGreaterThanOrEqual(0);
    expect(updateAt).toBeGreaterThan(captureAt);
    expect(teardownAt).toBeGreaterThan(updateAt);
  });

  it("goes on to teardown whatever happens, reporting the failure and keeping a proposal", () => {
    expect(procedure).toMatch(/Whatever its outcome, go on to step 5/);
    expect(brainUpdate).toMatch(/A failure never holds the cleanup/);
    expect(brainUpdate).toMatch(/`muggle brain propose --slot <slot> --implemented`.*set `brainUpdate` to the reason and go on to step 5/);
  });
});

describe("nothing reaches the brain unapproved", () => {
  it("writes the approved part and proposes the rest", () => {
    expect(brainUpdate).toMatch(/Write only what the user approved/);
    expect(brainUpdate).toMatch(/Everything else is a proposal/);
    expect(replies).toMatch(/write nothing to the brain here/);
  });

  it("records a proposal only when the user names it", () => {
    expect(brainLines).toMatch(/Never approve one for them, and never write one they did not name/);
  });
});

describe("a brain update PR starts nothing", () => {
  it("is never titled as a design", () => {
    expect(brainUpdate).toMatch(/titled `docs\(brain\): record <goal>`/);
    expect(brainUpdate).toMatch(/Never title it `\[DESIGN\]`/);
  });

  it("owes no update of its own", () => {
    expect(brainUpdate).toMatch(/not for a PR in the brain itself: .*`Design PR for:`.*`Brain update for:`/);
    expect(brainUpdate).toMatch(/an update never triggers another/);
  });
});

describe("the brain stays out of public text", () => {
  it("names the brain's PRs only where the repository is known to be private", () => {
    expect(closingComment).toMatch(/named nowhere in it .* unless `muggle brain check --repo <owner\/repo>` prints `target=private`/);
    expect(closingComment).toMatch(/`target=public`, `target=unknown` and a failed check all leave it out/);
  });

  it("keeps the brain lines in the session", () => {
    expect(brainLines).toMatch(/the session message, and only it/);
  });

  it("checks the PR text before creating the PR", () => {
    expect(openPr).toMatch(/no `Relied on` line, no name, link or quote/);
    expect(openPr.indexOf("#brain-check")).toBeLessThan(openPr.indexOf("5. **Create:**"));
  });
});

describe("the check changes nothing for users without a brain, and is never skipped", () => {
  it("runs only with a brain connected", () => {
    expect(brainCheck).toMatch(/^Only when the slot's `state\.md` has a `Brain:` other than `none`\. Otherwise skip this section\.$/m);
  });

  it("answers a refusal by rewording", () => {
    expect(brainCheck).toMatch(/a check that could not finish included: publish nothing yet/);
    expect(brainCheck).toMatch(/Reword what it names/);
    expect(brainCheck).toMatch(/Never skip the check/);
  });
});
