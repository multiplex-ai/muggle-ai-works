/**
 * Static contract lint for video taste.
 *
 * The video deliverable check applies the user's video editing taste to the
 * frames it extracts. The reading rule lives in one shared file, so the flow
 * and the agents that make a video read the profile the same way, and the
 * taste stays local.
 *
 * Prose is the implementation here. These assertions do NOT catch an agent that
 * reads the contract and ignores it.
 */

import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { sectionBody } from "./helpers/markdown-sections";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHARED_DIR = path.resolve(__dirname, "../../../plugin/skills/_shared");

const VIDEO_TASTE = fs.readFileSync(path.join(SHARED_DIR, "video-taste.md"), "utf8");
const VIDEO_FLOW = fs.readFileSync(path.join(SHARED_DIR, "deliverable-categories", "video.md"), "utf8");
const TASTE_SECTION = sectionBody(VIDEO_FLOW, /^## Taste$/m);

describe("parser sanity: refuse to pass vacuously", () => {
  it("finds the taste section of the video flow", () => {
    expect(TASTE_SECTION.length).toBeGreaterThan(200);
  });
});

describe("the video taste reader", () => {
  it("reads only the video editing discipline from the local profile", () => {
    expect(VIDEO_TASTE).toContain("muggle-local-taste-profile-get");
    expect(VIDEO_TASTE).toContain('disciplines: ["VideoEditing"]');
    expect(VIDEO_TASTE).not.toContain("muggle-remote-");
  });

  it("applies a preference only where its context matches", () => {
    expect(VIDEO_TASTE).toContain("`appliesWhen`");
  });

  it("carries on without asking when there is no profile", () => {
    expect(VIDEO_TASTE).toMatch(/No profile, nothing that matches, or a failed read: carry on without asking/);
  });

  it("records the preferences an agent making a video applied, locally", () => {
    expect(VIDEO_TASTE).toContain("muggle-local-taste-application-record");
    expect(VIDEO_TASTE).toContain('outcome: "Applied"');
  });

  it("links nothing back to the flow or the categories index", () => {
    expect(VIDEO_TASTE).not.toMatch(/\]\([^)]*deliverable-categories/);
  });
});

describe("the video flow's taste section", () => {
  it("reads taste through the shared reader", () => {
    expect(TASTE_SECTION).toContain("](../video-taste.md)");
  });

  it("runs after the probes and judges the frames the review already extracted", () => {
    expect(VIDEO_FLOW.indexOf("## Probes")).toBeLessThan(VIDEO_FLOW.indexOf("## Taste"));
    expect(VIDEO_FLOW.indexOf("## Review")).toBeLessThan(VIDEO_FLOW.indexOf("## Taste"));
    expect(TASTE_SECTION).toContain("same frames the review viewed");
  });

  it("fails the check on a violated preference and never on one that stills cannot show", () => {
    expect(TASTE_SECTION).toContain("A violated preference makes the verdict `FAIL`");
    expect(TASTE_SECTION).toContain("`not observable`");
  });

  it("records each finding as held, violated or not observable", () => {
    expect(TASTE_SECTION).toContain("muggle-local-taste-application-record");
    expect(TASTE_SECTION).toContain('consumer: "VideoCheck"');
    for (const outcome of ["Held", "Violated", "NotObservable"]) {
      expect(TASTE_SECTION).toContain(outcome);
    }
  });

  it("states when no taste was applied instead of staying silent", () => {
    expect(TASTE_SECTION).toContain("`taste: none applied`");
  });

  it("keeps the profile and the frames off public pull requests and off the network", () => {
    expect(TASTE_SECTION).toContain("only the counts");
    expect(TASTE_SECTION).toContain("nothing here uploads a frame or the profile");
  });
});
