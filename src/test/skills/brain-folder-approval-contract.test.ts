/** Static contract of the brain steps in muggle-do, from finding the brain to the customer's approval. */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections";

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..", "plugin");
const read = (pluginPath: string): string => fs.readFileSync(path.join(PLUGIN_DIR, pluginPath), "utf8").replace(/\r\n/g, "\n");

const brainDoc = read("skills/_shared/brain.md");
const findIt = sectionBody(brainDoc, /^## Find it$/m);
const approval = sectionBody(brainDoc, /^## Approval in a folder$/m);
const outOfReach = sectionBody(brainDoc, /^## When it cannot be used$/m);
const privacy = sectionBody(brainDoc, /^## Keep it private$/m);
const designStage = read("skills/do/design.md");
const designPr = sectionBody(designStage, /^## Design PR$/m);
const folderBrain = sectionBody(designStage, /^## Folder brain$/m);
const preFlight = read("skills/do/pre-flight.md");
const requirements = read("skills/do/requirements.md");
const backgroundRun = read("skills/do/background-run.md");
const inputRouting = read("skills/do/input-routing.md");
const doRunner = read("agents/do-runner.md");

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds every section under test", () => {
    for (const body of [findIt, approval, outOfReach, privacy, designPr, folderBrain]) {
      expect(body.length).toBeGreaterThan(50);
    }
  });

  it("links only to headings that exist", () => {
    const anchorsByDoc = { "brain.md": headingAnchors(brainDoc), "design.md": headingAnchors(designStage) };
    for (const doc of [designStage, preFlight, requirements, backgroundRun, inputRouting]) {
      for (const [, docName, anchor] of doc.matchAll(/\((?:\.\.\/_shared\/)?(brain\.md|design\.md)#([\w-]+)\)/g)) {
        expect(anchorsByDoc[docName as keyof typeof anchorsByDoc], `${docName}#${anchor}`).toContain(anchor);
      }
    }
  });
});

describe("only the customer approves a folder design", () => {
  it("says so in the shared page, unattended runs included", () => {
    expect(approval).toMatch(/Only the customer ticks the approval box\./);
    expect(approval).toMatch(/Never tick it, never edit its block, and never run `muggle brain approve` on your own judgment/);
    expect(approval).toMatch(/background and unattended runs, under `frontloadQuestions=always`/);
    expect(approval).toMatch(/Silence is not approval/);
  });

  it("repeats it where the agent acts", () => {
    expect(folderBrain).toMatch(/Only the customer ticks the box; you never approve for them, unattended or not/);
    expect(folderBrain).toMatch(/When `approve` refuses, the design is not approved: build nothing/);
    expect(doRunner).toMatch(/start no `muggle brain wait`, and never approve it yourself/);
  });

  it("shows a changed document again before taking the user's word for it", () => {
    for (const section of [approval, folderBrain]) expect(section).toMatch(/`muggle brain show --slot [^`]+ --json`[\s\S]*--seen <version>/);
    expect(approval).toMatch(/Never pass a version the user was not shown/);
  });

  it("accepts a public place only on the user's own yes", () => {
    expect(findIt).toMatch(/add `--allow-public` only after they say yes to it in this session/);
    expect(findIt).toMatch(/Never pass it on your own/);
  });

  it("names what recording the shipped design reads", () => {
    expect(designPr).toMatch(/head the decisions `## Decisions`/);
    expect(designPr).toMatch(/`Replaces: <brain document>` line/);
    expect(designPr).toMatch(/`Brain design: <home path>` line/);
  });

  it("offers no box where a tick cannot be traced to a person", () => {
    expect(approval).toMatch(/folder other people can edit has no box/);
  });
});

describe("the folder path replaces the design PR, and nothing else does", () => {
  it("opens no PR and resumes the existing way", () => {
    expect(folderBrain).toMatch(/No PR, no design slot and no PR watcher/);
    expect(folderBrain).not.toMatch(/gh pr create|glab mr create|muggle decision post/);
    expect(folderBrain).toMatch(/`resume slug=<slug>`/);
  });

  it("keeps a Git brain on the design PR, carrying the design doc alone", () => {
    expect(designPr).toMatch(/With a Git brain, the doc's home is that repository.*the design doc is the PR's only file/);
  });

  it("keeps today's home when no brain is connected", () => {
    expect(designPr).toMatch(/Otherwise it is the location the project's agent instructions .*else `docs\/designs\/<slug>\.md`/);
    expect(preFlight).toMatch(/with `Brain: none`, `Designs stay with the repository's own docs/);
  });

  it("hands a background run's wait to the main session", () => {
    expect(doRunner).toMatch(/Stage 2\.5 — design awaiting the brain/);
    expect(backgroundRun).toMatch(/Stage 2\.5 — design awaiting the brain/);
  });
});

describe("an unusable brain never falls back silently", () => {
  it("keeps the draft and waits", () => {
    expect(outOfReach).toMatch(/Never write the design anywhere else/);
    expect(findIt).toMatch(/Any other failure counts as `unreachable`, never as `none`/);
    expect(folderBrain).toMatch(/`Design: pending — brain unreachable` or `Design: pending — brain unconfirmed`/);
  });
});

describe("past decisions are read before building and stay private", () => {
  it("reads them in Stage 2 and lists what was relied on", () => {
    expect(requirements).toMatch(/\*\*Read past decisions\.\*\*/);
    expect(requirements).toMatch(/^\*\*Relied on:\*\*/m);
    expect(requirements).toMatch(/never goes into a PR/);
  });

  it("treats unknown visibility as public", () => {
    expect(privacy).toMatch(/visibility is unknown counts as public/);
  });
});
