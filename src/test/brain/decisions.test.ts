import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { approveDesign } from "../../brain/approval/decideDesign.js";
import { submitDesign } from "../../brain/approval/submitDesign.js";
import { ApprovalMethod, type ApprovalDeps } from "../../brain/approval/types.js";
import { markImplemented, readDesignDecisions } from "../../brain/decisions/decisionText.js";
import { proposeDecision, proposeImplemented } from "../../brain/decisions/propose.js";
import { listProposals, recordApproved, recordSlot } from "../../brain/decisions/record.js";
import { DecisionProblem, ProposalStage } from "../../brain/decisions/types.js";
import { describeNewBrain, saveDefaultBrain } from "../../brain/setting/brainStore.js";
import { BrainEditors, BrainKind } from "../../brain/setting/types.js";
import { BRAIN_URL, commitAll, git, makeFolder, serveFrom, writeFiles } from "./document-fixtures.js";

const DRAFT = "# CSV export\n\nRows stream.\n\n## Decisions\n\nReplaces: decisions/old-export.md\n\n- Stream rows, because files are large.\n\n## Out of scope\n\nExcel.\n";
const failures = (result: { recorded: { failure?: string }[] }): (string | undefined)[] => result.recorded.map(({ failure }) => failure);
const written = (result: { recorded: { writtenPaths: string[] }[] }): string[] => result.recorded.flatMap(({ writtenPaths }) => writtenPaths);

let dataDir: string;
let root: string;
let repository: string;
let slot: string;
let deps: ApprovalDeps;

const inBrain = (path: string, from = root): string => readFileSync(join(from, path), "utf8");
const writeState = (design: string, brain: string): void =>
  writeFiles(slot, { "design.md": DRAFT, "state.md": `- Working tree: ${repository}\n- Brain: ${brain} (ready)\n\nDesign: ${design}\n` });

beforeEach(() => {
  dataDir = join(makeFolder(), ".muggle-ai");
  root = makeFolder();
  repository = makeFolder();
  slot = join(makeFolder(), "csv-export");
  mkdirSync(slot);
  git(repository, "init", "--quiet");
  deps = { dataDir: dataDir, runGit: () => null, nowMs: () => Date.parse("2030-02-03T04:05:06Z") };
});

describe("a folder brain", () => {
  beforeEach(() => {
    saveDefaultBrain({ ...describeNewBrain({ kind: BrainKind.Folder, location: root }), editors: BrainEditors.OnlyMe }, dataDir);
    writeFiles(root, { "decisions/old-export.md": "# Old export\n" });
    writeState("pending — brain approval", `folder ${root}`);
  });
  const approve = (): void => {
    submitDesign(slot, deps);
    approveDesign(slot, ApprovalMethod.Session, deps);
  };

  it("marks the approved design implemented and writes its decisions, once", () => {
    approve();
    const result = recordSlot(slot, undefined, deps);
    expect(failures(result)).toEqual([undefined]);
    expect(written(result)).toEqual(["decisions/csv-export.md", "designs/csv-export.md"]);
    expect(inBrain("decisions/csv-export.md")).toBe(
      "# CSV export\n\n- **Status:** Accepted\n- **Date:** 2030-02-03\n- **Design:** [designs/csv-export.md](../designs/csv-export.md)\n\nReplaces: [decisions/old-export.md](old-export.md)\n\n- Stream rows, because files are large.\n",
    );
    expect(inBrain("designs/csv-export.md")).toMatch(/^# CSV export\n\n\*\*Status:\*\* Implemented 2030-02-03\n\nRows stream/);
    expect(inBrain("decisions/old-export.md")).toBe("# Old export\n");
    expect(written(recordSlot(slot, undefined, deps))).toEqual([]);
    expect(readdirSync(join(root, "decisions")).sort()).toEqual(["csv-export.md", "old-export.md"]);
    expect(listProposals(deps)).toEqual([]);
  });

  it("writes nothing for a design nobody approved, and no proposal", () => {
    submitDesign(slot, deps);
    proposeDecision(slot, "Use tabs", "Because.", deps);
    const before = inBrain("designs/csv-export.md");
    expect(recordSlot(slot, undefined, deps).recorded).toEqual([]);
    expect(proposeImplemented(slot, deps)).toBeUndefined();
    expect(inBrain("designs/csv-export.md")).toBe(before);
    approveDesign(slot, ApprovalMethod.Session, deps);
    recordSlot(slot, undefined, deps);
    expect(existsSync(join(root, "decisions/use-tabs.md"))).toBe(false);
  });

  it("keeps a proposal after its slot is deleted, and writes it once the user approves", () => {
    const { id } = proposeDecision(slot, "Use  tabs", "# Use tabs\n\nBecause they align.\n", deps);
    expect(proposeDecision(slot, "Use tabs", "# Use tabs\n\nBecause they align.\n", deps).id).toBe(id);
    rmSync(slot, { recursive: true });
    expect(listProposals(deps).map(({ title, slotName }) => [title, slotName])).toEqual([["Use tabs", "csv-export"]]);
    expect(written(recordApproved(id, undefined, deps))).toEqual(["decisions/use-tabs.md"]);
    expect(inBrain("decisions/use-tabs.md")).toBe("# Use tabs\n\n- **Status:** Accepted\n- **Date:** 2030-02-03\n\nBecause they align.\n");
    expect(written(recordApproved(id, undefined, deps))).toEqual([]);
    expect(listProposals(deps)).toEqual([]);
    expect(() => recordApproved("p-none", undefined, deps)).toThrow(expect.objectContaining({ problem: DecisionProblem.UnknownProposal }));
  });

  it("keeps what an outage held back, and writes it after the slot is gone", () => {
    approve();
    renameSync(root, `${root}-away`);
    expect(failures(recordSlot(slot, undefined, deps))).toEqual([expect.stringContaining("unreachable")]);
    const id = proposeImplemented(slot, deps)?.id ?? "";
    expect(existsSync(root)).toBe(false);
    rmSync(slot, { recursive: true });
    renameSync(`${root}-away`, root);
    expect(listProposals(deps).map((proposal) => proposal.id)).toEqual([id]);
    expect(written(recordApproved(id, undefined, deps))).toEqual(["decisions/csv-export.md", "designs/csv-export.md"]);
  });

  it("reports a design that is gone, keeps the proposal, and never takes another document's name", () => {
    approve();
    renameSync(join(root, "designs/csv-export.md"), join(root, "designs/moved.md"));
    writeFiles(root, { "decisions/csv-export.md": "# Theirs\n" });
    const result = recordSlot(slot, undefined, deps);
    expect(failures(result)).toEqual([expect.stringContaining("designs/csv-export.md is not in the brain")]);
    expect(written(result)).toEqual(["decisions/csv-export-2.md"]);
    expect(inBrain("decisions/csv-export.md")).toBe("# Theirs\n");
    expect(listProposals(deps)).toHaveLength(1);
    renameSync(join(root, "designs/moved.md"), join(root, "designs/csv-export.md"));
    expect(written(recordSlot(slot, undefined, deps))).toEqual(["designs/csv-export.md"]);
  });

  it("writes only to the brain a proposal was meant for", () => {
    const { id } = proposeDecision(slot, "Use tabs", "Because.", deps);
    const other = makeFolder();
    saveDefaultBrain(describeNewBrain({ kind: BrainKind.Folder, location: other }), dataDir);
    rmSync(root, { recursive: true });
    expect(failures(recordApproved(id, undefined, deps))).toHaveLength(1);
    expect(readdirSync(other)).toEqual([]);
    expect(listProposals(deps)).toHaveLength(1);
  });

  it("refuses an empty or secret proposal, no brain, and a damaged store", () => {
    expect(() => proposeDecision(slot, "Use tabs", " ", deps)).toThrow(expect.objectContaining({ problem: DecisionProblem.NothingToPropose }));
    expect(() => proposeDecision(slot, "Login", "password: hunter2hunter2", deps)).toThrow(/looks like it holds a key or password/);
    const store = join(dataDir, "muggle-do", "brain-proposals.json");
    mkdirSync(join(dataDir, "muggle-do"), { recursive: true });
    writeFileSync(store, "{");
    expect(() => proposeDecision(slot, "Use tabs", "Because.", deps)).toThrow(expect.objectContaining({ problem: DecisionProblem.StoreUnreadable }));
    expect(readFileSync(store, "utf8")).toBe("{");
    saveDefaultBrain({ kind: BrainKind.None }, dataDir);
    writeFileSync(join(slot, "state.md"), `- Working tree: ${repository}\n`);
    expect(() => proposeDecision(slot, "Use tabs", "Because.", deps)).toThrow(expect.objectContaining({ problem: DecisionProblem.NoBrain }));
  });
});

describe("a git brain", () => {
  let worktree: string;
  beforeEach(() => {
    saveDefaultBrain(describeNewBrain({ kind: BrainKind.Git, location: BRAIN_URL }), dataDir);
    writeFiles(root, { "designs/2030-csv.md": `${DRAFT.replace("files are large", "the reviewer said so")}` });
    git(root, "init", "--quiet", "-b", "main");
    git(root, "remote", "add", "origin", BRAIN_URL);
    commitAll(root);
    worktree = join(makeFolder(), "update");
    git(root, "worktree", "add", "--quiet", "-b", "update", worktree);
    deps = { ...deps, runGit: serveFrom(root) };
    writeState("finalized — design PR https://github.com/acme/handbook/pull/4 merged 2030-02-01T00:00:00Z", `git ${BRAIN_URL}`);
    writeFileSync(join(slot, "state.md"), `${readFileSync(join(slot, "state.md"), "utf8")}Brain design: designs/2030-csv.md\n`);
  });

  it("writes the merged design's decisions and the change's proposals into a worktree, and lists them until merged", () => {
    proposeDecision(slot, "Use tabs", "Because.", deps);
    expect(failures(recordSlot(slot, undefined, deps))).toEqual([expect.stringContaining("--worktree"), expect.stringContaining("--worktree")]);
    const result = recordSlot(slot, worktree, deps);
    expect(failures(result)).toEqual([undefined, undefined]);
    expect(written(result)).toEqual(["decisions/2030-csv.md", "designs/2030-csv.md", "decisions/use-tabs.md"]);
    expect(inBrain("decisions/2030-csv.md", worktree)).toContain("because the reviewer said so");
    expect(git(worktree, "log", "--oneline").trim().split("\n")).toHaveLength(1);
    expect(written(recordSlot(slot, worktree, deps))).toEqual([]);
    rmSync(slot, { recursive: true });
    expect(listProposals(deps).map(({ stage }) => stage)).toEqual([ProposalStage.InPullRequest, ProposalStage.InPullRequest]);
    commitAll(worktree);
    git(root, "merge", "--quiet", "update");
    expect(listProposals(deps)).toEqual([]);
  });

  it("fails rather than report nothing to record when the slot does not say where the design is", () => {
    writeState("finalized — design PR https://github.com/acme/handbook/pull/4 merged 2030-02-01T00:00:00Z", `git ${BRAIN_URL}`);
    const problem = expect.objectContaining({ problem: DecisionProblem.NoDesignPath });
    expect(() => recordSlot(slot, worktree, deps)).toThrow(problem);
    expect(() => proposeImplemented(slot, deps)).toThrow(problem);
  });

  it("writes one approved proposal through a worktree, and into no other repository", () => {
    const { id } = proposeDecision(slot, "Use tabs", "Because.", deps);
    git(repository, "remote", "add", "origin", "https://github.com/acme/web.git");
    expect(failures(recordApproved(id, repository, deps))).toEqual([expect.stringContaining("is not the root of a worktree")]);
    expect(written(recordApproved(id, worktree, deps))).toEqual(["decisions/use-tabs.md"]);
  });
});

describe("reading and marking a design", () => {
  it("takes the decisions section alone, with the replaced decision named elsewhere", () => {
    expect(readDesignDecisions("# A\n\nReplaces: x.md\n\n## Decisions\n\n### One\n\n```\n## not a heading\n```\n\n## Next\n")).toEqual({
      title: "A",
      text: "Replaces: x.md\n\n### One\n\n```\n## not a heading\n```",
    });
    expect(readDesignDecisions("Just text")).toEqual({ text: "" });
  });

  it("replaces a status line, or adds one without breaking the page", () => {
    expect(markImplemented("# A\r\n\r\n**Status:** Accepted\r\n", "D")).toBe("# A\r\n\r\n**Status:** Implemented D\r\n");
    expect(markImplemented("---\nowner: x\n---\nText\n", "D")).toBe("---\nowner: x\n---\n\n**Status:** Implemented D\nText\n");
    expect(markImplemented("# A\n\n## B\n\nStatus: later\n", "D")).toBe("# A\n\n**Status:** Implemented D\n\n## B\n\nStatus: later\n");
  });
});
