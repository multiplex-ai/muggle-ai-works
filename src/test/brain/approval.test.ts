import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { approveDesign, rejectDesign } from "../../brain/approval/decideDesign.js";
import { showDesign } from "../../brain/approval/showDesign.js";
import { submitDesign } from "../../brain/approval/submitDesign.js";
import { ApprovalMethod, ApprovalProblem, ApprovalState, WaitOutcome, type ApprovalDeps, type WaitDeps } from "../../brain/approval/types.js";
import { checkApproval, waitForApproval } from "../../brain/approval/waitForApproval.js";
import { describeNewBrain, saveDefaultBrain } from "../../brain/setting/brainStore.js";
import { BrainEditors, BrainKind } from "../../brain/setting/types.js";
import { BRAIN_URL, git, makeFolder, writeFiles } from "./document-fixtures.js";

const PATH = "designs/csv-export.md";
const DRAFT = "# CSV export\n\nRows stream as they are read.\n";
const NOW = Date.parse("2030-02-03T04:05:06.000Z");
const refusal = (problem: ApprovalProblem): unknown => expect.objectContaining({ problem: problem });

let dataDir: string;
let root: string;
let slot: string;
let deps: ApprovalDeps;

const inBrain = (): string => readFileSync(join(root, PATH), "utf8");
const inSlot = (name = "design.md"): string => readFileSync(join(slot, name), "utf8");
const edit = (change: (text: string) => string): void => writeFileSync(join(root, PATH), change(inBrain()));
const tick = (): void => edit((text) => text.replace("- [ ] **Approve", "- [x] **Approve"));
const connect = (editors: BrainEditors, location = root): void =>
  saveDefaultBrain({ ...describeNewBrain({ kind: BrainKind.Folder, location: location }), editors: editors }, dataDir);

beforeEach(() => {
  dataDir = join(makeFolder(), ".muggle-ai");
  root = makeFolder();
  const repository = makeFolder();
  git(repository, "init", "--quiet");
  slot = join(makeFolder(), "csv-export");
  mkdirSync(slot);
  writeFiles(slot, {
    "design.md": DRAFT,
    "state.md": `# State\n\n- Working tree: ${repository}\n- Brain: folder ${root} (ready)\n\nDesign: pending — brain approval\n\n## Blockers\nnone\n`,
  });
  connect(BrainEditors.OnlyMe);
  deps = { dataDir: dataDir, runGit: () => null, nowMs: () => NOW };
});

describe("submitting", () => {
  it("files the design where the map says, with one unticked box, and waits", () => {
    writeFiles(root, { "MUGGLE-BRAIN.md": "| Section | Path |\n| --- | --- |\n| Designs | plans/new |\n" });
    expect(submitDesign(slot, deps)).toEqual({ documentPath: join(root, "plans/new/csv-export.md"), path: "plans/new/csv-export.md", hasApprovalBox: true });
    const text = readFileSync(join(root, "plans/new/csv-export.md"), "utf8");
    expect(text.startsWith(DRAFT)).toBe(true);
    expect(text.match(/- \[ \] \*\*Approve this design/g)).toHaveLength(1);
    expect(checkApproval(slot, deps)).toBe(ApprovalState.Waiting);
  });

  it("clears the box when submitted again, and an old box counts for nothing", () => {
    submitDesign(slot, deps);
    tick();
    const ticked = inBrain();
    writeFileSync(join(slot, "design.md"), `${DRAFT}\nNew section.\n`);
    submitDesign(slot, deps);
    expect(inBrain()).toContain("New section.");
    expect(checkApproval(slot, deps)).toBe(ApprovalState.Waiting);
    edit(() => ticked);
    expect(checkApproval(slot, deps)).toBe(ApprovalState.Waiting);
    expect(() => approveDesign(slot, ApprovalMethod.Tick, deps)).toThrow(refusal(ApprovalProblem.NoValidTick));
    expect(readdirSync(join(root, "designs"))).toEqual(["csv-export.md"]);
  });

  it("keeps the customer's edits when submitted again, and refuses to choose between two edits", () => {
    submitDesign(slot, deps);
    edit((text) => text.replace("stream", "arrive"));
    submitDesign(slot, deps);
    expect(inBrain()).toContain("Rows arrive");
    expect(inSlot()).toContain("Rows arrive");

    edit((text) => text.replace("arrive", "flow"));
    writeFileSync(join(slot, "design.md"), DRAFT.replace("stream", "jump"));
    expect(() => submitDesign(slot, deps)).toThrow(refusal(ApprovalProblem.BothEdited));
    expect(inBrain()).toContain("Rows flow");
  });

  it("takes another name beside someone else's document, and adopts one with the same text", () => {
    writeFiles(root, { [PATH]: "# Theirs\n" });
    expect(submitDesign(slot, deps).path).toBe("designs/csv-export-2.md");
    expect(inBrain()).toBe("# Theirs\n");
    rmSync(join(slot, "brain-approval.json"));
    expect(submitDesign(slot, deps).path).toBe("designs/csv-export-2.md");
  });

  it("files again in the brain connected since", () => {
    submitDesign(slot, deps);
    tick();
    root = makeFolder();
    connect(BrainEditors.OnlyMe);
    writeFileSync(join(slot, "state.md"), inSlot("state.md").replace(/- Brain: .*/, `- Brain: folder ${root} (ready)`));
    expect(() => approveDesign(slot, ApprovalMethod.Tick, deps)).toThrow(refusal(ApprovalProblem.BrainChanged));
    submitDesign(slot, deps);
    expect(inBrain()).toContain("CSV export");
  });

  it("refuses an empty draft, a git brain and a settled design", () => {
    writeFileSync(join(slot, "design.md"), "\n");
    expect(() => submitDesign(slot, deps)).toThrow(refusal(ApprovalProblem.NoDesign));
    writeFileSync(join(slot, "design.md"), DRAFT);
    writeFileSync(join(slot, "state.md"), inSlot("state.md").replace(/- Brain: .*\n/, ""));
    saveDefaultBrain(describeNewBrain({ kind: BrainKind.Git, location: BRAIN_URL }), dataDir);
    expect(() => submitDesign(slot, deps)).toThrow(refusal(ApprovalProblem.NotAFolder));
    writeFileSync(join(slot, "state.md"), inSlot("state.md").replace("pending — brain approval", "pending — design PR https://github.com/acme/web/pull/1"));
    expect(() => submitDesign(slot, deps)).toThrow(refusal(ApprovalProblem.NotWaiting));
  });
});

describe("approving", () => {
  it.each(["\n", "\r\n"])("finalizes on a tick and builds the customer's text, with line ending %j", (lineEnding) => {
    for (const name of ["design.md", "state.md"]) writeFileSync(join(slot, name), inSlot(name).replace(/\n/g, lineEnding));
    submitDesign(slot, deps);
    tick();
    edit((text) => text.replace("stream", "arrive"));
    expect(approveDesign(slot, ApprovalMethod.Tick, deps)).toEqual({ wasAlreadyApproved: false });
    expect(inSlot()).toBe(DRAFT.replace("stream", "arrive").replace(/\n/g, lineEnding));
    const state = inSlot("state.md");
    expect(state).toContain(`${lineEnding}Design: finalized — approved in the brain (tick) 2030-02-03T04:05:06.000Z${lineEnding}${lineEnding}## Blockers${lineEnding}`);
    expect(state).not.toContain("pending");
    if (lineEnding === "\r\n") expect(state).not.toMatch(/[^\r]\n/);
    expect(approveDesign(slot, ApprovalMethod.Session, deps)).toEqual({ wasAlreadyApproved: true });
    expect(inSlot("state.md")).toBe(state);
    expect(checkApproval(slot, deps)).toBe(ApprovalState.Settled);
  });

  it("finds the tick after an editor tidied the page", () => {
    submitDesign(slot, deps);
    edit((text) => text.replace("-->\n- [ ]", "-->\n\n* [X]"));
    expect(checkApproval(slot, deps)).toBe(ApprovalState.Ticked);
  });

  it("refuses a tick when the box is unticked, doubled, unmarked or gone", () => {
    submitDesign(slot, deps);
    const unticked = inBrain();
    const box = unticked.slice(unticked.indexOf("<!--")).replace("[ ]", "[x]");
    for (const text of [unticked, `${unticked}\n${box}`, `${DRAFT}\n- [x] **Approve this design.**\n`, DRAFT]) {
      edit(() => text);
      expect(checkApproval(slot, deps)).toBe(ApprovalState.Waiting);
      expect(() => approveDesign(slot, ApprovalMethod.Tick, deps)).toThrow(refusal(ApprovalProblem.NoValidTick));
    }
    expect(inSlot("state.md")).toContain("Design: pending — brain approval");
    expect(inSlot()).toBe(DRAFT);
  });

  it("adds no box in a shared folder and ignores a tick there, but takes the user's word", () => {
    submitDesign(slot, deps);
    tick();
    connect(BrainEditors.Shared);
    expect(checkApproval(slot, deps)).toBe(ApprovalState.Waiting);
    expect(() => approveDesign(slot, ApprovalMethod.Tick, deps)).toThrow(refusal(ApprovalProblem.NoValidTick));
    expect(submitDesign(slot, deps).hasApprovalBox).toBe(false);
    expect(inBrain()).toBe(DRAFT);
    approveDesign(slot, ApprovalMethod.Session, deps);
    expect(inSlot("state.md")).toContain("approved in the brain (session)");
  });

  describe("by the user's word in a shared folder", () => {
    const change = (from: string, to: string): void => edit((text) => text.replace(from, to));
    const approve = (seenVersion?: string): unknown => approveDesign(slot, ApprovalMethod.Session, deps, seenVersion);
    beforeEach(() => {
      connect(BrainEditors.Shared);
      submitDesign(slot, deps);
    });

    it("refuses text someone else changed since it was filed", () => {
      change("stream", "vanish");
      expect(() => approve()).toThrow(refusal(ApprovalProblem.ChangedSinceSeen));
      expect(() => approve()).toThrow(/changed.*[Ss]how/);
      expect(inSlot()).toBe(DRAFT);
      expect(inSlot("state.md")).toContain("Design: pending — brain approval");
    });

    it("approves the changed text once the user has seen that version", () => {
      change("stream", "arrive");
      const shown = showDesign(slot, deps);
      expect(shown).toMatchObject({ documentPath: join(root, PATH), text: inBrain(), isChangedSinceFiled: true });
      expect(inSlot()).toBe(DRAFT);
      approve(shown.version);
      expect(inSlot()).toContain("Rows arrive");
      expect(inSlot("state.md")).toContain("approved in the brain (session)");
    });

    it("refuses text changed again after it was shown, even back to what was filed", () => {
      change("stream", "arrive");
      const { version } = showDesign(slot, deps);
      change("arrive", "vanish");
      expect(() => approve(version)).toThrow(refusal(ApprovalProblem.ChangedSinceSeen));
      change("vanish", "stream");
      expect(() => approve(version)).toThrow(refusal(ApprovalProblem.ChangedSinceSeen));
      expect(inSlot("state.md")).toContain("Design: pending — brain approval");
    });

    it("does not count someone's change as seen because the design was submitted again", () => {
      change("stream", "vanish");
      submitDesign(slot, deps);
      submitDesign(slot, deps);
      expect(() => approve()).toThrow(refusal(ApprovalProblem.ChangedSinceSeen));
      const shown = showDesign(slot, deps);
      expect(shown.isChangedSinceFiled).toBe(true);
      approve(shown.version);
      expect(inSlot()).toContain("Rows vanish");
    });

    it("shows nothing before the design is filed", () => {
      rmSync(join(slot, "brain-approval.json"));
      expect(() => showDesign(slot, deps)).toThrow(refusal(ApprovalProblem.NotSubmitted));
    });
  });

  it("refuses a design that was never filed, or whose document is gone", () => {
    expect(() => approveDesign(slot, ApprovalMethod.Session, deps)).toThrow(refusal(ApprovalProblem.NotSubmitted));
    submitDesign(slot, deps);
    rmSync(join(root, PATH));
    expect(() => approveDesign(slot, ApprovalMethod.Session, deps)).toThrow(refusal(ApprovalProblem.DocumentMissing));
  });

  it("records a rejection once, and never turns it into an approval", () => {
    submitDesign(slot, deps);
    tick();
    rejectDesign(slot, deps);
    const state = inSlot("state.md");
    expect(state).toMatch(/^Design: rejected — in the brain 2030-/m);
    rejectDesign(slot, deps);
    expect(inSlot("state.md")).toBe(state);
    expect(() => approveDesign(slot, ApprovalMethod.Tick, deps)).toThrow(refusal(ApprovalProblem.NotWaiting));
  });
});

describe("waiting", () => {
  const waitDeps = (onSleep: (count: number) => void, lifetimeMs = 60 * 60_000): WaitDeps => {
    let nowMs = NOW;
    let count = 0;
    return {
      ...deps,
      nowMs: () => nowMs,
      lifetimeMs: lifetimeMs,
      sleep: vi.fn(async (durationMs: number) => {
        nowMs += durationMs;
        count += 1;
        onSleep(count);
      }),
    };
  };

  it("ends on a tick without approving, and survives an outage in between", async () => {
    submitDesign(slot, deps);
    const wait = waitDeps((count) => {
      if (count === 1) renameSync(root, `${root}-away`);
      if (count === 2) renameSync(`${root}-away`, root);
      if (count === 3) tick();
    });
    await expect(waitForApproval(slot, wait)).resolves.toBe(WaitOutcome.Ticked);
    expect(inSlot("state.md")).toContain("Design: pending — brain approval");
  });

  it("files a draft held back by an outage once the brain is back", async () => {
    renameSync(root, `${root}-away`);
    expect(() => submitDesign(slot, deps)).toThrow(refusal(ApprovalProblem.BrainNotReady));
    expect(existsSync(root)).toBe(false);
    await expect(waitForApproval(slot, waitDeps((count) => count === 2 && renameSync(`${root}-away`, root)))).resolves.toBe(WaitOutcome.BrainBack);
    submitDesign(slot, deps);
    submitDesign(slot, deps);
    expect(readdirSync(join(root, "designs"))).toEqual(["csv-export.md"]);
  });

  it("expires after its lifetime, and ends when the design is settled another way", async () => {
    submitDesign(slot, deps);
    const wait = waitDeps(() => undefined, 12_000);
    await expect(waitForApproval(slot, wait)).resolves.toBe(WaitOutcome.Expired);
    expect(wait.sleep).toHaveBeenCalledTimes(3);
    await expect(waitForApproval(slot, waitDeps(() => rejectDesign(slot, deps), 0))).resolves.toBe(WaitOutcome.Settled);
    rmSync(slot, { recursive: true });
    await expect(waitForApproval(slot, waitDeps(() => undefined))).resolves.toBe(WaitOutcome.Settled);
  });
});
