/**
 * Layer 1 of the skill-gate eval: static contract lint.
 *
 * Pins that muggle-do never starts Stage 3 Build before the design is
 * finalized: Stage 2.5 is the only writer of the `Design: finalized` line,
 * Stage 3 refuses to edit without it, and the user approves by merging a
 * design PR — never a prompt — which neither autonomy nor
 * `frontloadQuestions=always` defaults away.
 *
 * Prose is the implementation here. These assertions do NOT catch an agent that
 * reads the rule and ignores it; the muggle-do adherence eval does.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseDeclaredStages } from "../../guardrails/mandatoryStages.js";
import { sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILLS_DIR = path.resolve(__dirname, "../../..", "plugin", "skills");
const DESIGN_STAGE_DOC = path.join(SKILLS_DIR, "do", "design.md");
const BUILD_STAGE_DOC = path.join(SKILLS_DIR, "do", "build.md");
const PRE_FLIGHT_DOC = path.join(SKILLS_DIR, "do", "pre-flight.md");
const CLEANUP_STAGE_DOC = path.join(SKILLS_DIR, "do", "cleanup.md");
const INPUT_ROUTING_DOC = path.join(SKILLS_DIR, "do", "input-routing.md");
const MUGGLE_DO_SKILL_DOC = path.join(SKILLS_DIR, "muggle-do", "SKILL.md");
const FRONTLOAD_GATE_DOC = path.join(SKILLS_DIR, "muggle-preferences", "preference-gates", "frontloadQuestions.md");
const DESIGN_FINALIZED_LINE = "Design: finalized";

const read = (docPath: string): string => fs.readFileSync(docPath, "utf8");

const designStage = read(DESIGN_STAGE_DOC);
const designPr = sectionBody(designStage, /^## Design PR.*$/m);
const cleanupStage = read(CLEANUP_STAGE_DOC);
const buildJob = sectionBody(read(BUILD_STAGE_DOC), /^## Your job.*$/m);
const preFlightDoc = read(PRE_FLIGHT_DOC);
const preFlightResolution = sectionBody(preFlightDoc, /^## Resolving the decisions.*$/m);
const preFlightNonNegotiables = sectionBody(preFlightDoc, /^## Non-negotiables.*$/m);
const muggleDoSkill = read(MUGGLE_DO_SKILL_DOC);
const definitionOfDone = sectionBody(muggleDoSkill, /^### Definition of Done.*$/m);

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds every section under test", () => {
    for (const [name, body] of Object.entries({
      designPr: designPr,
      buildJob: buildJob,
      preFlightResolution: preFlightResolution,
      preFlightNonNegotiables: preFlightNonNegotiables,
      definitionOfDone: definitionOfDone,
    })) {
      expect(body.length, `section not found or empty: ${name}`).toBeGreaterThan(50);
    }
  });
});

describe("Stage 2.5 sits between Requirements and Build", () => {
  it("is declared by the forward route right after requirements.md", () => {
    const forwardStages = parseDeclaredStages(read(PRE_FLIGHT_DOC));
    expect(forwardStages.indexOf("design.md")).toBe(forwardStages.indexOf("requirements.md") + 1);
    expect(forwardStages.indexOf("build.md")).toBe(forwardStages.indexOf("design.md") + 1);
  });

  it("has its row in the pipeline table", () => {
    expect(muggleDoSkill).toMatch(/^\| 2\.5 \| Design .*\(\.\.\/do\/design\.md\) \|$/m);
  });
});

describe("Stage 2.5 holds the build until its design PR merges", () => {
  it("opens a ready design PR instead of asking for approval", () => {
    expect(designPr).toMatch(/This stage makes no question-tool call/);
    expect(designPr).toMatch(/never a draft/);
    expect(designPr).toMatch(/Title `\[DESIGN\] <goal>`/);
    expect(designPr).toMatch(/Merging this PR approves the design and starts the build/);
  });

  it("settles the design PR's walkthrough without a browser run", () => {
    expect(designPr).toMatch(/MUGGLE_E2E_SKIP: NOT_APPLICABLE: design document only/);
  });

  it("watches the design PR from its own slot, never holding it", () => {
    expect(designPr).toMatch(/<slug>-design/);
    expect(designPr).toMatch(/`Design PR for: <slug>`/);
    expect(designPr).toMatch(/\*\*without\*\* `forward_stages_in_flight`/);
    expect(designPr).toMatch(/`Design: pending — design PR <url>`/);
  });

  it("posts pre-flight's open decisions on the design PR before arming its watch", () => {
    expect(designPr).toMatch(/Post each of the build slot's `## Open decisions` on the design PR, before arming/);
    expect(designPr).toMatch(/muggle decision post .*--id preflight-<item>.*--default <n> --blocks preflight/);
    expect(designPr.indexOf("muggle decision post")).toBeLessThan(designPr.indexOf("Then arm its watch"));
  });

  it("ends the forward turn awaiting the merge", () => {
    expect(designStage).toMatch(/MUGGLE_STAGE_SKIP: design PR awaiting merge/);
  });

  it("leaves the merge to the user under frontloadQuestions and unattended runs", () => {
    expect(designStage).toMatch(/`frontloadQuestions=always` never defaults it/);
    expect(designStage).toMatch(/unattended still stops here/);
    expect(read(FRONTLOAD_GATE_DOC)).toMatch(/approving a design before it is built/);
    expect(read(FRONTLOAD_GATE_DOC)).toMatch(/merging its design PR — is never asked/);
  });

  it("never reopens a design state.md already records", () => {
    expect(designStage).toMatch(/\*\*Already decided\.\*\*/);
    expect(designStage).toMatch(/`Design: finalized` → the stage is closed: reopen nothing/);
    expect(designStage).toMatch(/`Design: pending` → .*Open no second PR/);
    expect(designStage).toMatch(/`Design: rejected` → .*Build nothing/);
  });

  it("exempts only a user-supplied spec or a trivial change — pre-flight asks nothing, so it approves nothing", () => {
    expect(designStage).toMatch(/^1\. \*\*Spec supplied\.\*\*/m);
    expect(designStage).toMatch(/^2\. \*\*Trivial change\.\*\*.*When unsure, it is not trivial\./ms);
    expect(designStage).toMatch(/^3\. \*\*Everything else\*\* goes through the design PR/m);
    expect(designStage).not.toMatch(/approved in pre-flight/i);
  });
});

describe("merging the design PR approves the design and resumes the build", () => {
  it("records the finalized line in the build slot and dispatches resume on merge", () => {
    expect(cleanupStage).toMatch(/`Design: finalized — design PR <url> merged/);
    expect(cleanupStage).toMatch(/invoke the `muggle-do` skill with arguments `resume slug=<build-slug>`/);
  });

  it("records a rejection when the design PR closes unmerged", () => {
    expect(cleanupStage).toMatch(/`closed` → `Design: rejected — design PR <url> closed unmerged/);
  });

  it("routes the resume directive to the forward pipeline", () => {
    expect(read(INPUT_ROUTING_DOC)).toMatch(/\*\*Resume\*\* — a `resume` token and `slug=<slug>`.*forward pipeline/);
  });

  it("lets a design slot's review cycles edit only its design doc", () => {
    expect(buildJob).toMatch(/`Design PR for: <slug>`.*edit only the file its `Design doc:` line names/);
  });
});

describe("Stage 3 refuses to build without a finalized design", () => {
  it("checks the finalized line before any edit", () => {
    const gateStep = buildJob.indexOf(DESIGN_FINALIZED_LINE);
    expect(gateStep).toBeGreaterThanOrEqual(0);
    expect(gateStep).toBeLessThan(buildJob.indexOf("**Apply the change**"));
    expect(buildJob).toMatch(/Without it, edit nothing/);
  });

  it("is a Definition-of-Done line before the PR opens", () => {
    expect(definitionOfDone).toContain(`\`${DESIGN_FINALIZED_LINE}\` recorded in \`state.md\``);
  });
});

describe("pre-flight never asks in the session", () => {
  it("takes branch name and PR target silently", () => {
    expect(preFlightResolution).toMatch(/\*\*Branch name\*\* — never asked/);
    expect(preFlightResolution).toMatch(/\*\*PR target branch\*\* — never asked/);
  });

  it("never adds a confirm-the-defaults question, in the session or on the PR", () => {
    expect(preFlightResolution).toMatch(/Never add a "confirm these defaults\?" question, in the session or on the PR/);
  });

  it("calls no question tool and ends no turn on a question", () => {
    expect(preFlightDoc).toMatch(/Pre-flight makes no question-tool call and ends no turn on a question/);
    expect(preFlightNonNegotiables).toMatch(/Zero questions in the session\..*never a question-tool call/);
    expect(preFlightDoc).not.toMatch(/^## The consolidated questionnaire/m);
  });

  it("takes the default for an open item and keeps the cycle running on it", () => {
    expect(preFlightResolution).toMatch(/an open item still takes its default now, and the cycle runs on it until the user answers/);
  });

  it("records open decisions in state.md for the design PR, posting nothing when no design PR is owed", () => {
    expect(preFlightResolution).toMatch(/Record each one in `state\.md` under `## Open decisions`.*`preflight-<item>`/);
    expect(preFlightResolution).toMatch(/When Stage 2\.5 opens a design PR, it posts them there as decision comments/);
    expect(preFlightResolution).toMatch(/no design PR is owed .* nothing is posted: the default stands/);
    expect(preFlightDoc).toMatch(/^## Open decisions$/m);
  });

  it("only the user's own answer opts out of validation", () => {
    expect(preFlightResolution).toMatch(/\*\*Skip validation\*\*.*Only the user's own answer picks it/);
  });
});
