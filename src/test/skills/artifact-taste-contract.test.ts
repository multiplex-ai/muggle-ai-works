/**
 * Static contract lint for artifact taste.
 *
 * One shared reader tells every agent how the user's taste reaches the work it makes and how Muggle's artifact check
 * holds that work to it, and every deliverable check runs the same check for its taste step. The taste stays on this
 * machine.
 *
 * Prose is the implementation here. These assertions do NOT catch an agent that reads the contract and ignores it.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { TASTE_ARTIFACT_CHECK_TOOL_NAME } from "../../taste-check/constants.js";
import { headingAnchors, sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_DIR = path.resolve(__dirname, "../../../plugin/skills/_shared");
const CATEGORIES_DIR = path.join(SHARED_DIR, "deliverable-categories");

const ARTIFACT_TASTE = fs.readFileSync(path.join(SHARED_DIR, "artifact-taste.md"), "utf8");
const HOST_TOOL_EQUIVALENTS = fs.readFileSync(path.join(SHARED_DIR, "host-tool-equivalents.md"), "utf8");
const DELIVERABLE_CHECKS = sectionBody(ARTIFACT_TASTE, /^## Deliverable checks$/m);
const CATEGORY_FLOWS = new Map(
  fs
    .readdirSync(CATEGORIES_DIR)
    .filter((fileName) => fileName.endsWith(".md"))
    .map((fileName) => [fileName, fs.readFileSync(path.join(CATEGORIES_DIR, fileName), "utf8")]),
);
const TASTE_SECTIONS = new Map([...CATEGORY_FLOWS].map(([fileName, flow]) => [fileName, sectionBody(flow, /^## Taste$/m)]));

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds the deliverable checks section and every category flow", () => {
    expect(DELIVERABLE_CHECKS.length).toBeGreaterThan(200);
    expect(CATEGORY_FLOWS.size).toBeGreaterThanOrEqual(7);
  });
});

describe("the artifact taste reader", () => {
  it("reads the local profile for the artifact's discipline plus General", () => {
    expect(ARTIFACT_TASTE).toContain("muggle-local-taste-profile-get");
    expect(ARTIFACT_TASTE).toContain('disciplines: ["<discipline or td_ id>"]');
    expect(ARTIFACT_TASTE).not.toContain("muggle-remote-");
  });

  it("files documents and published text as Writing, and keeps an email and code where they are", () => {
    expect(ARTIFACT_TASTE).toMatch(/documents, decks, slide notes and text published to a code host are `Writing`/);
    expect(ARTIFACT_TASTE).toMatch(/an email template, or a draft saved or queued, is `Email`/);
  });

  it("applies a preference only where its context matches", () => {
    expect(ARTIFACT_TASTE).toContain("`appliesWhen`");
  });

  it("gives every finding a fix-or-keep path with a closed set of reasons", () => {
    expect(ARTIFACT_TASTE).toContain("`Kept <finding id> (session-instruction | repository-standard | not-a-violation): <why>`");
    expect(ARTIFACT_TASTE).toContain("releases after three blocks");
    expect(ARTIFACT_TASTE).toContain("never hold the turn");
  });

  it("runs the check by hand where no hook runs it, as the host tool equivalents name it", () => {
    expect(ARTIFACT_TASTE).toContain(TASTE_ARTIFACT_CHECK_TOOL_NAME);
    expect(HOST_TOOL_EQUIVALENTS).toContain("| Muggle's artifact check when your turn ends |");
    expect(HOST_TOOL_EQUIVALENTS).toContain(`Run \`${TASTE_ARTIFACT_CHECK_TOOL_NAME}\` before you report`);
  });

  it("keeps Code, Email, Writing and custom taste away from Muggle Test runs", () => {
    expect(ARTIFACT_TASTE).toContain("Code, Email, Writing and custom disciplines are never served to a Muggle Test run");
  });

  it("carries on without asking when there is no profile", () => {
    expect(ARTIFACT_TASTE).toMatch(/No profile, nothing that matches, or a failed read: carry on without asking/);
  });

  it("links nothing back to the flows or the categories index", () => {
    expect(ARTIFACT_TASTE).not.toMatch(/\]\([^)]*deliverable-categories/);
  });
});

describe("every deliverable check's taste step", () => {
  it("runs the artifact check through the shared reader", () => {
    expect(headingAnchors(ARTIFACT_TASTE)).toContain("deliverable-checks");
    for (const [fileName, tasteSection] of TASTE_SECTIONS) {
      expect(tasteSection, fileName).toContain("](../artifact-taste.md#deliverable-checks)");
    }
  });

  it("runs after the review", () => {
    for (const [fileName, flow] of CATEGORY_FLOWS) {
      expect(flow.indexOf("## Review"), fileName).toBeLessThan(flow.indexOf("## Taste"));
    }
  });

  it("fails on a violation that stands, never on a row the deliverable cannot show", () => {
    expect(DELIVERABLE_CHECKS).toContain("A violation that stands, neither fixed nor kept with a reason, makes the verdict `FAIL`");
    expect(DELIVERABLE_CHECKS).toContain("comes back `not observable`, with `passed` unset; it never fails the check");
    for (const fileName of ["email.md", "video.md", "image.md", "research.md"]) {
      expect(TASTE_SECTIONS.get(fileName), fileName).toContain("A violation that stands makes the verdict `FAIL`");
    }
  });

  it("keeps a run's screens advisory", () => {
    expect(TASTE_SECTIONS.get("web.md")).toContain("`runIds`");
    expect(TASTE_SECTIONS.get("web.md")).toContain("the verdict never fails on it");
  });

  it("judges an email as Email whatever file it was saved as", () => {
    expect(TASTE_SECTIONS.get("email.md")).toContain('`deliverableDiscipline: "Email"`');
  });

  it("records through the check and states when no taste was applied", () => {
    expect(DELIVERABLE_CHECKS).toContain('`consumer: "ArtifactCheck"`');
    expect(DELIVERABLE_CHECKS).toContain("`taste: none applied`");
  });

  it("keeps the profile and the deliverable off public pull requests and off the network", () => {
    expect(DELIVERABLE_CHECKS).toContain("only the counts");
    expect(DELIVERABLE_CHECKS).toContain("nothing here uploads the deliverable or the profile");
  });
});
