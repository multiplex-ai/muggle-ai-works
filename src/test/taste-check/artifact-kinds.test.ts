import * as path from "path";
import { describe, expect, it } from "vitest";

import { TasteDiscipline } from "../../../packages/mcps/src/shared/taste-profile/types.js";
import { resolveFileArtifactKind } from "../../taste-check/artifact-discipline.js";
import { selectJudgedText, selectRunScreens } from "../../taste-check/artifact-content.js";
import { isPublishingCommand, listCommandOutputPaths, readPublishedText } from "../../taste-check/command-artifacts.js";
import { TASTE_CHECK_ARTIFACT_MAX_CHARACTERS, TASTE_CHECK_CHANGE_CONTEXT_LINES, TASTE_CHECK_RUN_MAX_SCREENS } from "../../taste-check/constants.js";
import { TasteArtifactMedium } from "../../taste-check/types.js";

const REPO = path.resolve("/repo");
const DATA_DIR = path.resolve("/home/dev/.muggle-ai");

const disciplineOf = (relativePath: string): string | undefined => resolveFileArtifactKind(path.join(REPO, relativePath), DATA_DIR)?.disciplineId;

describe("the discipline an artifact's kind gives it", () => {
  it.each([
    ["docs/design.md", TasteDiscipline.Writing],
    ["README.MD", TasteDiscipline.Writing],
    ["notes/outreach-design.md", TasteDiscipline.Writing],
    ["src/index.ts", TasteDiscipline.Code],
    ["Dockerfile", TasteDiscipline.Code],
    ["config/app.yaml", TasteDiscipline.Code],
    ["drafts/welcome.eml", TasteDiscipline.Email],
    ["emails/welcome.md", TasteDiscipline.Email],
    ["templates/newsletter-dec.html", TasteDiscipline.Email],
    ["renders/demo.mp4", TasteDiscipline.VideoEditing],
    ["assets/hero.png", TasteDiscipline.ImageGeneration],
  ])("%s is %s", (relativePath, disciplineId) => {
    expect(disciplineOf(relativePath)).toBe(disciplineId);
  });

  it.each([
    "node_modules/pkg/readme.md",
    "dist/index.js",
    ".env.local",
    "pnpm-lock.yaml",
    "test-results/screenshots/step1.png",
    "data/rows.csv",
  ])("%s is not an artifact", (relativePath) => {
    expect(disciplineOf(relativePath)).toBeUndefined();
  });

  it("never takes Muggle's own state, the taste files included", () => {
    expect(resolveFileArtifactKind(path.join(DATA_DIR, "taste", "profile.md"), DATA_DIR)).toBeUndefined();
  });

  it("sends a video as frames and an image as itself", () => {
    expect(resolveFileArtifactKind(path.join(REPO, "renders/demo.mp4"), DATA_DIR)?.medium).toBe(TasteArtifactMedium.Video);
    expect(resolveFileArtifactKind(path.join(REPO, "assets/hero.png"), DATA_DIR)?.medium).toBe(TasteArtifactMedium.Image);
  });
});

describe("what a shell command made", () => {
  it("names the files a redirection, tee, an output flag or a write cmdlet writes", () => {
    expect(listCommandOutputPaths("cat > docs/plan.md <<'EOF'\n# Plan > x\nEOF", REPO)).toEqual([path.join(REPO, "docs/plan.md")]);
    expect(listCommandOutputPaths("echo hi | tee notes.txt", REPO)).toEqual([path.join(REPO, "notes.txt")]);
    expect(listCommandOutputPaths("ffmpeg -i in.mov -o renders/out.mp4", REPO)).toEqual([path.join(REPO, "renders/out.mp4")]);
    expect(listCommandOutputPaths('Set-Content -Path "docs/a b.md" -Value x', REPO)).toEqual([path.join(REPO, "docs/a b.md")]);
  });

  it("names no file for a stream silenced or merged, or a path only the shell knew", () => {
    expect(listCommandOutputPaths("pnpm test 2>&1 > /dev/null", REPO)).toEqual([]);
    expect(listCommandOutputPaths('echo x > "$OUT"', REPO)).toEqual([]);
  });

  it("names the media file a renderer writes as its last argument", () => {
    expect(listCommandOutputPaths("npx remotion render src/index.ts Promo out/promo.mp4", REPO)).toEqual([path.join(REPO, "out/promo.mp4")]);
    expect(listCommandOutputPaths('ffmpeg -y -i in.mov -vf "scale=1280:-2" \\\n  renders/cut.mp4 2>&1 | tail -3', REPO)).toEqual([
      path.join(REPO, "renders/cut.mp4"),
    ]);
    expect(listCommandOutputPaths('magick "art/hero raw.png" -resize 50% "assets/hero small.png"', REPO)).toEqual([path.join(REPO, "assets/hero small.png")]);
    expect(listCommandOutputPaths("C:/tools/ffmpeg.exe -i a.mp4 -frames:v 1 thumbs/a.jpg && echo done", REPO)).toEqual([path.join(REPO, "thumbs/a.jpg")]);
  });

  it("names nothing a renderer only reads or previews", () => {
    expect(listCommandOutputPaths("ffmpeg -i in.mov", REPO)).toEqual([]);
    expect(listCommandOutputPaths("magick identify assets/hero.png", REPO)).toEqual([]);
    expect(listCommandOutputPaths("npx remotion studio src/index.ts", REPO)).toEqual([]);
    expect(listCommandOutputPaths('git commit -m "convert hero.png to webp"', REPO)).toEqual([]);
  });

  it("reads the text a pull request publishes from its flags, a here-document and a body file", () => {
    expect(readPublishedText('gh pr create --title "Add export" --body "Exports rows as CSV."', REPO)).toBe("Add export\n\nExports rows as CSV.");
    expect(readPublishedText(`gh pr comment 7 --body "$(cat <<'EOF'\nThanks, fixed.\nEOF\n)"`, REPO)).toBe("Thanks, fixed.");
    expect(readPublishedText("gh api repos/o/r/pulls/1/comments/2/replies -f body=Done", REPO)).toBe("Done");
  });

  it("takes Muggle's own posts and non-publishing commands as no published text", () => {
    expect(isPublishingCommand("muggle decision post --pr 1 --blocks x")).toBe(false);
    expect(readPublishedText('gh pr comment 1 --body "<!-- muggle-walkthrough --> results"', REPO)).toBeUndefined();
    expect(readPublishedText("gh pr view 1", REPO)).toBeUndefined();
  });
});

describe("what the judge reads of an artifact", () => {
  it("reads a text within the bound whole", () => {
    expect(selectJudgedText("short text", undefined)).toEqual({ text: "short text", isChangedPartOnly: false });
  });

  it("reads a long text's changed lines with the lines around them", () => {
    const checkedLines = Array.from({ length: 2_000 }, (_, lineIndex) => `line ${lineIndex} ${"x".repeat(20)}`);
    const currentLines = [...checkedLines];
    currentLines[1_000] = "the changed line";
    const judged = selectJudgedText(currentLines.join("\n"), checkedLines.join("\n"));

    expect(judged.isChangedPartOnly).toBe(true);
    expect(judged.text).toContain("the changed line");
    expect(judged.text.split("\n")).toHaveLength(TASTE_CHECK_CHANGE_CONTEXT_LINES * 2 + 1);
    expect(judged.text.length).toBeLessThanOrEqual(TASTE_CHECK_ARTIFACT_MAX_CHARACTERS);
  });

  it("shows a run's last screen first, then earlier ones spread across the run, within the bound", () => {
    const screens = Array.from({ length: 30 }, (_, screenIndex) => `step${String(screenIndex).padStart(3, "0")}.jpg`);
    const chosen = selectRunScreens(screens);

    expect(chosen[0]).toBe("step029.jpg");
    expect(chosen).toHaveLength(TASTE_CHECK_RUN_MAX_SCREENS);
    expect(new Set(chosen).size).toBe(chosen.length);
  });
});
