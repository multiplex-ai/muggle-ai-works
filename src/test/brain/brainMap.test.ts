import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { formatBrainMap, parseBrainMap, resolveSectionPaths } from "../../brain/map/brainMap.js";
import { normalizeBrainPath } from "../../brain/map/brainPath.js";
import { BRAIN_MAP_FILE_NAME, MAX_HEADINGS_PER_FOLDER, MAX_OUTLINE_FOLDERS } from "../../brain/map/constants.js";
import { outlineKnowledgeBase } from "../../brain/map/outline.js";
import { layOutStarter } from "../../brain/map/starter.js";
import { BrainSection, StarterOutcome, type BrainMap } from "../../brain/map/types.js";
import { GIT_DIRECTORY_ALIASES } from "./git-directory-aliases.js";

describe("the brain map", () => {
  it.each(GIT_DIRECTORY_ALIASES)("refuses a path through the git directory alias %j", (name) => {
    expect(normalizeBrainPath(`${name}/hooks`)).toBeUndefined();
    expect(normalizeBrainPath(`docs/${name}/hooks`)).toBeUndefined();
  });

  it("refuses names Windows reads as a parent folder, and keeps ordinary ones", () => {
    expect(normalizeBrainPath(".. /x")).toBeUndefined();
    expect(normalizeBrainPath(".../x")).toBeUndefined();
    expect(normalizeBrainPath("git/.github/digit~1")).toBe("git/.github/digit~1");
  });

  it("reads hostile, very long lines without slowing down", () => {
    const startedAt = Date.now();
    const table = "| Section | Path |\n|---|---|\n";
    for (const filler of ["-", "|", " ", "#", "\\", "`", "*", "[", "]("]) {
      const long = filler.repeat(200_000);
      parseBrainMap(`# a${long}x\n# a ${long}x\n${table}| ${long}x | ${long}x |\n${long}x\n## How documents are written\n- a${long}x\n${long}x`);
    }
    expect(Date.now() - startedAt).toBeLessThan(3_000);
  });

  const map: BrainMap = {
    name: "Acme handbook",
    places: [
      { label: "Decisions", path: "log/choices", holds: "What we chose | and why" },
      { label: "Designs", path: "specs", holds: "One file per change" },
      { label: "Support \\ refunds", path: "support", holds: "" },
    ],
    writingRules: ["Name files by date.", "Link the decision a design relies on."],
  };

  it("round-trips", () => {
    expect(parseBrainMap(formatBrainMap(map))).toEqual(map);
    expect(parseBrainMap(`\uFEFF${formatBrainMap(map).replace(/\n/g, "\r\n")}`)).toEqual(map);
  });

  it("reads a hand-written map, whatever its column order, skipping paths outside the brain", () => {
    const written = [
      "# Notes ##",
      "```",
      "| Section | Path |",
      "|---|---|",
      "| Facts | example |",
      "```",
      "Path | Section",
      "--- | ---",
      "[specs](./specs/) | designs",
      "`docs\\log` | **Decisions**",
      "../elsewhere | Facts",
      "",
      "## How documents are written",
      "* Short,",
      "  and dated.",
      "## Other",
      "- not a rule",
    ].join("\n");
    expect(parseBrainMap(written)).toEqual({
      name: "Notes",
      places: [
        { label: "designs", path: "specs", holds: "" },
        { label: "Decisions", path: "docs/log", holds: "" },
      ],
      writingRules: ["Short, and dated."],
    });
  });

  it("falls back from the map to the setting to the default", () => {
    const sections = { [BrainSection.Designs]: "ignored", [BrainSection.Facts]: "product" };
    expect(resolveSectionPaths(map, sections)).toEqual({ decisions: "log/choices", designs: "specs", facts: "product" });
    expect(resolveSectionPaths(undefined, {})).toEqual({ decisions: "decisions", designs: "designs", facts: "facts" });
    expect(parseBrainMap("")).toEqual({ name: "", places: [], writingRules: [] });
  });

  it.each(["/etc", "../x", "a/../../x", "..\\x", "C:\\x", "C:x", "\\\\server\\x", "~/x", "a\0b", "", ".git/hooks"])("refuses the path %j", (path) => {
    expect(normalizeBrainPath(path)).toBeUndefined();
  });
});

describe("outlineKnowledgeBase", () => {
  let root: string;
  const put = (relativePath: string, contents = ""): void => {
    const segments = relativePath.split("/");
    mkdirSync(join(root, ...segments.slice(0, -1)), { recursive: true });
    writeFileSync(join(root, ...segments), contents);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "muggle-brain-outline-"));
  });

  it("lists folders, file counts and headings, skipping hidden, dependency and linked folders", () => {
    put("README.md", "---\ntitle: x\n---\n# Acme handbook\n## Later");
    put("decisions/2026/refunds.md", "# Refunds are manual\r\n");
    put("decisions/2026/logo.png");
    put(".git/config");
    put(".hidden.md", "# Hidden");
    put("node_modules/x/README.md", "# X");
    symlinkSync(join(root, "decisions"), join(root, "linked"), "junction");
    expect(outlineKnowledgeBase(root)).toEqual({
      folders: [
        { path: ".", fileCount: 1, headings: ["Acme handbook"] },
        { path: "decisions", fileCount: 0, headings: [] },
        { path: "decisions/2026", fileCount: 2, headings: ["Refunds are manual"] },
      ],
      isTruncated: false,
    });
  });

  it("stops at its limits and says so", () => {
    for (let index = 0; index <= MAX_OUTLINE_FOLDERS; index += 1) mkdirSync(join(root, `folder-${index}`));
    for (let index = 0; index <= MAX_HEADINGS_PER_FOLDER; index += 1) put(`note-${index}.md`, `# Note ${index}`);
    const outline = outlineKnowledgeBase(root);
    expect(outline.folders).toHaveLength(MAX_OUTLINE_FOLDERS);
    expect(outline.folders[0].headings).toHaveLength(MAX_HEADINGS_PER_FOLDER);
    expect(outline.isTruncated).toBe(true);
  });
});

describe("layOutStarter", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "muggle-brain-starter-"));
  });

  it("creates the map and its three folders in a new folder", () => {
    const folder = join(root, "new", "handbook");
    expect(layOutStarter(folder, "Acme handbook")).toBe(StarterOutcome.Created);
    expect(readdirSync(folder).sort()).toEqual([BRAIN_MAP_FILE_NAME, "decisions", "designs", "facts"]);
    const map = parseBrainMap(readFileSync(join(folder, BRAIN_MAP_FILE_NAME), "utf8"));
    expect(map.name).toBe("Acme handbook");
    expect(map.places.map((place) => place.path)).toEqual(["decisions", "designs", "facts"]);
  });

  it("accepts an empty folder holding only what the system leaves", () => {
    writeFileSync(join(root, ".DS_Store"), "");
    expect(layOutStarter(root, "Acme")).toBe(StarterOutcome.Created);
  });

  it("refuses a folder with contents, or a file, and writes nothing", () => {
    const file = join(root, "note.md");
    writeFileSync(file, "mine");
    expect(layOutStarter(root, "Acme")).toBe(StarterOutcome.NotEmpty);
    expect(layOutStarter(file, "Acme")).toBe(StarterOutcome.NotAFolder);
    expect(readdirSync(root)).toEqual(["note.md"]);
  });
});
