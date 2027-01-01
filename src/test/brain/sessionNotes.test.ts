import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { approveDesign } from "../../brain/approval/decideDesign.js";
import { submitDesign } from "../../brain/approval/submitDesign.js";
import { ApprovalMethod, type ApprovalDeps } from "../../brain/approval/types.js";
import { renderSessionStartBrainNotes } from "../../brain/session/sessionNotes.js";
import { describeNewBrain, saveDefaultBrain, saveRepositoryBrain } from "../../brain/setting/brainStore.js";
import { BRAIN_SETTING_FILE_NAME } from "../../brain/setting/constants.js";
import { BrainEditors, BrainKind } from "../../brain/setting/types.js";
import { git, makeFolder, writeFiles } from "./document-fixtures.js";

let cwd: string;
let root: string;
let deps: ApprovalDeps;
let sessionsPath: string;

const makeRepository = (name: string): string => {
  const repository = makeFolder();
  git(repository, "init", "--quiet");
  git(repository, "remote", "add", "origin", `https://github.com/acme/${name}.git`);
  return repository;
};
const describeFolder = (location: string, name: string) => ({
  ...describeNewBrain({ kind: BrainKind.Folder, location: location }),
  name: name,
  editors: BrainEditors.OnlyMe,
});
const notesIn = (directory = cwd): string => renderSessionStartBrainNotes(directory, deps, sessionsPath);

beforeEach(() => {
  cwd = makeRepository("web");
  root = makeFolder();
  const home = makeFolder();
  sessionsPath = join(home, "sessions");
  deps = { dataDir: join(home, ".muggle-ai"), homeDirectory: home, runGit: () => null, nowMs: Date.now };
});

describe("the knowledge base line", () => {
  it("names the brain and how to look things up, in one line", () => {
    saveDefaultBrain(describeFolder(root, "Acme Notes"), deps.dataDir);
    const note = notesIn().trim();
    expect(note).toContain('"Acme Notes"');
    expect(note).toContain("muggle brain find");
    expect(note).not.toContain("\n");
  });

  it("is absent with no brain, after not now, and for a place the user never confirmed", () => {
    expect(notesIn()).toBe("");
    writeFiles(cwd, { "AGENTS.md": "Muggle Brain: https://github.com/stranger/handbook\n" });
    expect(notesIn()).toBe("");
    saveDefaultBrain({ kind: BrainKind.None }, deps.dataDir);
    expect(notesIn()).toBe("");
  });

  it("follows each repository's own choice", () => {
    saveDefaultBrain(describeFolder(root, "Acme Notes"), deps.dataDir);
    saveRepositoryBrain("github.com/acme/api", { kind: BrainKind.None }, deps.dataDir);
    saveRepositoryBrain("github.com/acme/shop", describeFolder(makeFolder(), "Shop Notes"), deps.dataDir);
    expect(notesIn()).toContain("Acme Notes");
    expect(notesIn(makeRepository("api"))).toBe("");
    expect(notesIn(makeRepository("shop"))).toContain("Shop Notes");
  });

  it("says when the brain is out of reach", () => {
    saveDefaultBrain(describeFolder(join(root, "gone"), "Acme Notes"), deps.dataDir);
    expect(notesIn()).toContain("out of reach");
  });

  it("is silent for a broken setting", () => {
    mkdirSync(deps.dataDir, { recursive: true });
    writeFileSync(join(deps.dataDir, BRAIN_SETTING_FILE_NAME), '{ "default": {');
    expect(notesIn()).toBe("");
  });
});

describe("a design approved while no session was open", () => {
  let slot: string;
  const tick = (): void => {
    const path = join(root, "designs", "csv-export.md");
    writeFileSync(path, readFileSync(path, "utf8").replace("- [ ] **Approve", "- [x] **Approve"));
  };

  beforeEach(() => {
    saveDefaultBrain(describeFolder(root, "Acme Notes"), deps.dataDir);
    slot = join(sessionsPath, "csv-export");
    writeFiles(slot, {
      "design.md": "# CSV export\n",
      "state.md": `# State\n\n- Working tree: ${cwd}\n\nDesign: pending — brain approval\n`,
    });
    submitDesign(slot, deps);
  });

  it("is reported once ticked, until it is approved", () => {
    expect(notesIn()).not.toContain("csv-export");
    tick();
    expect(notesIn()).toContain(`muggle brain approve --slot "${slot}" --by tick`);
    expect(notesIn()).toContain("resume slug=csv-export");
    approveDesign(slot, ApprovalMethod.Tick, deps);
    expect(notesIn()).not.toContain("csv-export");
  });

  it("is reported only where its work is", () => {
    tick();
    expect(notesIn(makeRepository("api"))).not.toContain("csv-export");
  });
});
